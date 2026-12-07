"""Provedor Groq (gratuito, API compatível com OpenAI) — reserva do Analista NOC.

Entra quando o Gemini satura (503/429). Usa as mesmas ferramentas Python do analista:
gera o esquema OpenAI a partir da assinatura/docstring e roda o laço de tool-calling.
"""
import inspect
import json
import logging
import re
import time
from pathlib import Path
from typing import Literal, get_args, get_origin, get_type_hints

import httpx

CHAVE = Path("/root/.groq_key")
URL = "https://api.groq.com/openai/v1/chat/completions"
# gpt-oss-120b é o mais capaz com ferramentas; o 20b segura se o 120b der 503.
MODELOS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
TIMEOUT = 60
LIMITE_DESCRICAO = 140   # descrição curta no esquema: cada token aqui é reenviado a cada rodada
# Instrução só da Groq (tem teto de 8000 tokens/min): investigar com poucas chamadas economiza tokens
# e mantém a análise rápida. Não entra no prompt do Gemini/Claude.
EFICIENCIA = ("\n\nEFICIÊNCIA (responda rápido): o estado atual e os eventos recentes do host JÁ VIERAM no "
              "pedido, não busque de novo. Só chame outra ferramenta se faltar um dado essencial para a causa "
              "(no máximo 2 chamadas, sem repetir). Se o que veio basta, escreva o relatório direto.")
RODADAS_FERRAMENTA = 2        # depois disso a Groq é obrigada a escrever (tool_choice=none)
PRE_BUSCA_LIMITE = 2500       # chars de cada dado pré-buscado
RACIOCINIO = "low"            # gpt-oss: raciocínio curto = menos tokens de saída (contam no limite/min)
# A conta gratuita do Groq limita ~8000 tokens/min; o balde recarrega em segundos. Como reserva,
# em vez de desistir no 429 a gente espera o recarregamento (honrando o retry-after) e repete.
MAX_ESPERAS_429 = 6
TETO_ESPERA_429 = 12          # nunca espera mais que isso por recarga (segundos)
LIMITE_RESULTADO = 1500       # corta resultado de ferramenta: menos tokens = menos esbarrões no limite

log = logging.getLogger("analista")


def disponivel():
    return CHAVE.exists()


def _segundos(valor):
    """Converte '5', '8.077s' ou '4m19.2s' (headers do Groq) em segundos."""
    s = str(valor).strip()
    if re.fullmatch(r"[0-9.]+", s):
        return float(s)
    total = 0.0
    for num, un in re.findall(r"([0-9.]+)\s*(ms|m|s|h)", s):
        total += float(num) * {"ms": 0.001, "s": 1, "m": 60, "h": 3600}[un]
    return total or 5.0


def _post(cli, modelo, msgs, tools, chave, escolha="auto"):
    """Uma chamada ao Groq, esperando e repetindo em 429 (limite de taxa da conta gratuita)."""
    corpo = {"model": modelo, "messages": msgs, "temperature": 0.2, "reasoning_effort": RACIOCINIO}
    if tools:
        corpo |= {"tools": tools, "tool_choice": escolha}
    r = None
    for espera in range(MAX_ESPERAS_429 + 1):
        r = cli.post(URL, headers={"Authorization": f"Bearer {chave}"}, json=corpo)
        if r.status_code == 429 and espera < MAX_ESPERAS_429:
            ra = r.headers.get("retry-after") or r.headers.get("x-ratelimit-reset-tokens") or "5"
            seg = min(_segundos(ra) + 0.5, TETO_ESPERA_429)
            log.warning("Groq %s no limite de taxa (429), aguardando %.1fs e repetindo", modelo, seg)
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
    """Monta o esquema de ferramenta no formato OpenAI a partir da função Python."""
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
    desc = " ".join((fn.__doc__ or "").split())[:LIMITE_DESCRICAO]  # colapsa quebras e encurta
    return {"type": "function", "function": {
        "name": fn.__name__, "description": desc,
        "parameters": {"type": "object", "properties": props, "required": req}}}


def _pre_buscar(pedido, mapa):
    """Roda estado_atual e eventos_recentes antes da IA e põe o resultado no pedido.
    Cada rodada de ferramenta reenvia o histórico inteiro; buscar aqui corta rodadas e tokens."""
    achado = re.search(r"^Host: (.+)$", pedido, re.MULTILINE)
    if not achado:
        return pedido, set()
    host = achado.group(1).strip()
    blocos, buscadas = [], set()
    for nome, kwargs in (("estado_atual", {"host": host}), ("eventos_recentes", {"host": host, "horas": 6})):
        fn = mapa.get(nome)
        if fn is None:
            continue
        try:
            blocos.append(f"### {nome}({json.dumps(kwargs, ensure_ascii=False)})\n{str(fn(**kwargs))[:PRE_BUSCA_LIMITE]}")
            buscadas.add(nome)
        except Exception as e:
            log.warning("pré-busca %s falhou (%s); a IA pode chamar a ferramenta", nome, e)
    if not blocos:
        return pedido, set()
    return pedido + "\n\nDADOS JÁ COLETADOS:\n" + "\n\n".join(blocos), buscadas


def analisar(system, pedido, funcoes):
    """Mesma interface do provedor_gemini. Retorna (texto, metadados)."""
    chave = CHAVE.read_text().strip()
    mapa = {f.__name__: f for f in funcoes}
    pedido, buscadas = _pre_buscar(pedido, mapa)
    # Todas as ferramentas ficam na lista, inclusive as pré-buscadas: se o modelo pedir uma que não está
    # na lista, a Groq recusa a chamada inteira com 400 (aconteceu em 07/12). Pedir de novo só gasta uma rodada.
    tools = [_esquema(f) for f in funcoes] or None
    system = system + EFICIENCIA
    ultimo = None
    for modelo in MODELOS:
        try:
            texto, meta = _rodar(modelo, system, pedido, tools, mapa, chave)
            meta["pre_busca"] = sorted(buscadas)
            return texto, meta
        except httpx.HTTPStatusError as e:
            # 400 entra: chamada de ferramenta malformada pelo modelo é aleatória; o outro modelo costuma passar
            if e.response.status_code not in (400, 429, 500, 502, 503, 504):
                raise
            ultimo = e
            log.warning("Groq %s recusou/indisponível (%s: %s), tentando o próximo",
                        modelo, e.response.status_code, e.response.text[:300])
        except (httpx.TransportError, httpx.TimeoutException) as e:
            ultimo = e
            log.warning("Groq %s sem resposta (%s), tentando o próximo", modelo, type(e).__name__)
        except RuntimeError as e:  # resposta vazia: tenta o outro modelo antes de desistir da Groq
            ultimo = e
            log.warning("Groq %s sem relatório (%s), tentando o próximo", modelo, e)
    raise RuntimeError(f"todos os modelos Groq indisponíveis: {ultimo}")


def _rodar(modelo, system, pedido, tools, mapa, chave):
    inicio = time.time()
    msgs = [{"role": "system", "content": system}, {"role": "user", "content": pedido}]
    chamadas, uso = [], {}
    with httpx.Client(timeout=TIMEOUT) as cli:
        for rodada in range(RODADAS_FERRAMENTA + 1):
            # Última rodada: proíbe ferramenta, a IA tem que escrever o relatório com o que já tem
            escolha = "none" if rodada == RODADAS_FERRAMENTA else "auto"
            corpo = _post(cli, modelo, msgs, tools, chave, escolha)
            uso = corpo.get("usage") or uso
            m = corpo["choices"][0]["message"]
            tcs = m.get("tool_calls")
            if not tcs:
                meta = {"modelo": modelo, "segundos": round(time.time() - inicio, 1),
                        "tokens_entrada": uso.get("prompt_tokens", 0), "tokens_saida": uso.get("completion_tokens", 0),
                        "ferramentas": chamadas}
                texto = (m.get("content") or "").strip()
                if not texto:
                    raise RuntimeError("Groq devolveu resposta vazia")
                return texto, meta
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
                    chamadas.append(f"{nome}({json.dumps(args, ensure_ascii=False)})")
                    try:
                        res = fn(**args)
                    except Exception as e:
                        res = f"erro ao executar {nome}: {e}"
                msgs.append({"role": "tool", "tool_call_id": tc.get("id", ""), "content": str(res)[:LIMITE_RESULTADO]})
    raise RuntimeError("Groq: muitas iterações sem relatório final")
