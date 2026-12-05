"""Groq (gratuito, API compatível com OpenAI) — reserva do chat 'Pergunte ao NOC' quando o Gemini satura.

Gera o esquema OpenAI das ferramentas a partir das funções Python e roda o laço de tool-calling.
"""
import inspect
import json
import logging
import re
import time
from typing import Literal, get_args, get_origin, get_type_hints

import httpx

log = logging.getLogger("sennaguard.ia")
URL = "https://api.groq.com/openai/v1/chat/completions"
MODELOS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
MAX_ITER = 12
TIMEOUT = 45
# Conta gratuita do Groq: ~8000 tokens/min, recarrega em segundos. No 429 a gente espera e repete.
MAX_ESPERAS_429 = 5
TETO_ESPERA_429 = 12
LIMITE_RESULTADO = 2000


def _segundos(valor):
    s = str(valor).strip()
    if re.fullmatch(r"[0-9.]+", s):
        return float(s)
    total = 0.0
    for num, un in re.findall(r"([0-9.]+)\s*(ms|m|s|h)", s):
        total += float(num) * {"ms": 0.001, "s": 1, "m": 60, "h": 3600}[un]
    return total or 5.0


def _post(cli, modelo, msgs, tools, chave):
    """Uma chamada ao Groq, esperando e repetindo em 429 (limite de taxa gratuito)."""
    r = None
    for espera in range(MAX_ESPERAS_429 + 1):
        r = cli.post(URL, headers={"Authorization": f"Bearer {chave}"},
                     json={"model": modelo, "messages": msgs, "tools": tools,
                           "tool_choice": "auto" if tools else "none", "temperature": 0.2})
        if r.status_code == 429 and espera < MAX_ESPERAS_429:
            ra = r.headers.get("retry-after") or r.headers.get("x-ratelimit-reset-tokens") or "5"
            seg = min(_segundos(ra) + 0.5, TETO_ESPERA_429)
            log.warning("Groq %s no limite de taxa (429), aguardando %.1fs", modelo, seg)
            time.sleep(seg)
            continue
        r.raise_for_status()
        return r.json()
    r.raise_for_status()


def _tipo(anot):
    if anot is int:
        return {"type": "integer"}
    if anot is float:
        return {"type": "number"}
    if anot is bool:
        return {"type": "boolean"}
    if get_origin(anot) is Literal:
        return {"type": "string", "enum": [str(x) for x in get_args(anot)]}
    return {"type": "string"}


def _esquema(fn):
    sig = inspect.signature(fn)
    try:
        hints = get_type_hints(fn)
    except Exception:
        hints = {}
    props, req = {}, []
    for nome, par in sig.parameters.items():
        props[nome] = _tipo(hints.get(nome, str))
        if par.default is inspect.Parameter.empty:
            req.append(nome)
    return {"type": "function", "function": {
        "name": fn.__name__, "description": (fn.__doc__ or "").strip()[:1024],
        "parameters": {"type": "object", "properties": props, "required": req}}}


def conversar(system, mensagens, funcoes, chave):
    """mensagens: [{"papel": "usuario"|"ia", "texto": str}]. Retorna o texto da resposta."""
    mapa = {f.__name__: f for f in funcoes}
    tools = [_esquema(f) for f in funcoes] or None
    base = [{"role": "system", "content": system}]
    for m in mensagens:
        base.append({"role": "user" if m["papel"] == "usuario" else "assistant", "content": m["texto"]})
    ultimo = None
    for modelo in MODELOS:
        try:
            return _rodar(modelo, [dict(x) for x in base], tools, mapa, chave)
        except httpx.HTTPStatusError as e:
            if e.response.status_code not in (429, 500, 502, 503, 504):
                raise
            ultimo = e
            log.warning("Groq %s indisponível (%s), tentando o próximo", modelo, e.response.status_code)
        except (httpx.TransportError, httpx.TimeoutException) as e:
            ultimo = e
            log.warning("Groq %s sem resposta (%s), tentando o próximo", modelo, type(e).__name__)
    raise RuntimeError(f"Groq indisponível: {ultimo}")


def _rodar(modelo, msgs, tools, mapa, chave):
    with httpx.Client(timeout=TIMEOUT) as cli:
        for _ in range(MAX_ITER):
            m = _post(cli, modelo, msgs, tools, chave)["choices"][0]["message"]
            tcs = m.get("tool_calls")
            if not tcs:
                return (m.get("content") or "").strip()
            msgs.append({"role": "assistant", "content": m.get("content") or "", "tool_calls": tcs})
            for tc in tcs:
                nome = tc.get("function", {}).get("name", "")
                try:
                    args = json.loads(tc["function"].get("arguments") or "{}")
                    if not isinstance(args, dict):
                        args = {}
                except Exception:
                    args = {}
                fn = mapa.get(nome)
                if fn is None:
                    res = f"ferramenta '{nome}' não existe"
                else:
                    args = {k: v for k, v in args.items() if k in inspect.signature(fn).parameters}
                    try:
                        res = fn(**args)
                    except Exception as e:
                        res = f"erro ao executar {nome}: {e}"
                msgs.append({"role": "tool", "tool_call_id": tc.get("id", ""), "content": str(res)[:LIMITE_RESULTADO]})
    return "(não consegui concluir a resposta agora)"
