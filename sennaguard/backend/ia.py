"""Provedores de IA do SennaGuard, com a mesma regra do Analista IA do noc-senai-tcc:
Claude quando existir a chave da Anthropic; senão, Gemini (camada gratuita); sem chave, a IA fica desligada.

As ferramentas são funções Python com docstring e tipos: os dois SDKs montam o esquema a partir delas.
"""
import logging
import os
import time
from pathlib import Path

log = logging.getLogger("sennaguard.ia")

CHAVE_ANTHROPIC = Path(os.environ.get("SENNAGUARD_ANTHROPIC_KEY", "/etc/sennaguard/anthropic_key"))
CHAVE_GEMINI = Path(os.environ.get("SENNAGUARD_GEMINI_KEY", "/etc/sennaguard/gemini_key"))
CHAVE_GROQ = Path(os.environ.get("SENNAGUARD_GROQ_KEY", "/etc/sennaguard/groq_key"))
MODELO_CLAUDE = "claude-opus-5-5"
# Mesma ordem do Analista IA (provedor_gemini.py), medida no servidor: o 3.5-flash responde quase sempre,
# o flash-lite segura os picos e o flash-latest vive em 503. Um 429/503/timeout passa para o próximo.
MODELOS_GEMINI = ["gemini-3.5-flash", "gemini-flash-lite-latest", "gemini-flash-latest"]
TEMPO_LIMITE_MS = 15_000  # chat: se o Gemini não responde em 15 s, já cai no Groq


def _chave(caminho: Path, variavel: str):
    if os.environ.get(variavel):
        return os.environ[variavel].strip()
    try:
        return caminho.read_text().strip() or None
    except OSError:
        return None


def _ordem():
    """Provedores disponíveis, em ordem de preferência (o primeiro é o principal; os demais são reserva)."""
    o = []
    if _chave(CHAVE_ANTHROPIC, "ANTHROPIC_API_KEY"):
        o.append("claude")
    if _chave(CHAVE_GEMINI, "GEMINI_API_KEY"):
        o.append("gemini")
    if _chave(CHAVE_GROQ, "GROQ_API_KEY"):
        o.append("groq")
    return o


def provedor():
    ordem = _ordem()
    return ordem[0] if ordem else None


class IaIndisponivel(Exception):
    pass


def conversar(system: str, mensagens: list[dict], ferramentas: list) -> str:
    """mensagens: [{"papel": "usuario"|"ia", "texto": str}], a última é do usuário.
    Tenta os provedores em ordem; se o principal falhar/saturar, cai na reserva automaticamente."""
    ordem = _ordem()
    if not ordem:
        raise IaIndisponivel("A IA ainda não foi configurada no servidor (chave do Gemini, Groq ou Anthropic).")
    erros = []
    for p in ordem:
        try:
            if p == "claude":
                return _claude(system, mensagens, ferramentas)
            if p == "gemini":
                return _gemini(system, mensagens, ferramentas)
            if p == "groq":
                return _groq(system, mensagens, ferramentas)
        except IaIndisponivel as e:
            erros.append(f"{p}: {e}")
            log.warning("provedor %s indisponível, tentando a reserva: %s", p, e)
        except Exception as e:
            erros.append(f"{p}: {e}")
            log.warning("provedor %s falhou (%s), tentando a reserva", p, e)
    raise IaIndisponivel("Todos os provedores de IA estão indisponíveis agora. Tente de novo em instantes.")


def _groq(system, mensagens, ferramentas):
    import groq_ia
    return groq_ia.conversar(system, mensagens, ferramentas, _chave(CHAVE_GROQ, "GROQ_API_KEY"))


def gerar(system: str, pedido: str) -> str:
    """Uma resposta só, sem ferramentas (rascunho de artigo, explicação de diferença de configuração)."""
    return conversar(system, [{"papel": "usuario", "texto": pedido}], [])


# ---------------------------------------------------------------- Claude (SDK oficial, tool runner)
def _claude(system, mensagens, ferramentas):
    import anthropic
    from anthropic import beta_tool

    cliente = anthropic.Anthropic(api_key=_chave(CHAVE_ANTHROPIC, "ANTHROPIC_API_KEY"))
    historico = [{"role": "user" if m["papel"] == "usuario" else "assistant", "content": m["texto"]} for m in mensagens]
    runner = cliente.beta.messages.tool_runner(
        model=MODELO_CLAUDE,
        max_tokens=16000,
        system=system,
        tools=[beta_tool(f) for f in ferramentas],
        messages=historico,
        output_config={"effort": "medium"},
        # Se o classificador de segurança recusar, o servidor tenta outro modelo sozinho
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        max_iterations=12,
    )
    final = runner.until_done()
    if final.stop_reason == "refusal":
        return "Não consigo responder a isso. Reformule a pergunta sobre a rede ou os chamados."
    return "".join(b.text for b in final.content if b.type == "text").strip()


# ---------------------------------------------------------------- Gemini (google-genai, chamada automática das funções)
def _gemini(system, mensagens, ferramentas):
    from google import genai
    from google.genai import errors, types

    import httpx

    cliente = genai.Client(api_key=_chave(CHAVE_GEMINI, "GEMINI_API_KEY"),
                           http_options=types.HttpOptions(timeout=TEMPO_LIMITE_MS))
    historico = [types.Content(role="user" if m["papel"] == "usuario" else "model", parts=[types.Part(text=m["texto"])])
                 for m in mensagens[:-1]]
    # Uma passada rápida pelos modelos (sem esperas longas): se o Google saturar, o chamador já cai no Groq
    for modelo in MODELOS_GEMINI:
        try:
            chat = cliente.chats.create(model=modelo, history=historico, config=types.GenerateContentConfig(
                system_instruction=system, tools=ferramentas or None, temperature=0.2,
                automatic_function_calling=types.AutomaticFunctionCallingConfig(maximum_remote_calls=10)))
            return (chat.send_message(mensagens[-1]["texto"]).text or "").strip()
        except errors.APIError as e:
            if e.code not in (429, 500, 503, 504):
                raise
            log.warning("Gemini %s indisponível (%s), tentando o próximo", modelo, e.code)
        except (httpx.TimeoutException, httpx.TransportError) as e:
            log.warning("Gemini %s sem resposta (%s), tentando o próximo", modelo, type(e).__name__)
    raise IaIndisponivel("Gemini sobrecarregado agora.")
