"""Aviso no Telegram quando NENHUMA IA conseguiu analisar um incidente (Groq e Gemini fora).

Usa o mesmo bot e os mesmos chats da equipe do SennaGuard: lê TELEGRAM_TOKEN e o caminho do banco em
/etc/sennaguard/sennaguard.env (o analista roda como root). Manda no máximo 1 aviso a cada 30 min para
não inundar a equipe se a IA ficar fora por muito tempo. Qualquer erro aqui só vai para o log.
"""
import json
import logging
import sqlite3
import time
import urllib.error
import urllib.request
from html import escape
from pathlib import Path

ENV = Path("/etc/sennaguard/sennaguard.env")
CONTROLE = Path("/var/lib/noc-analista/ultimo_aviso_ia")
INTERVALO = 30 * 60
PAPEIS = ("Administrador", "Analista", "Operador")

log = logging.getLogger("analista")


def _env():
    dados = {}
    try:
        for linha in ENV.read_text().splitlines():
            if "=" in linha and not linha.lstrip().startswith("#"):
                k, v = linha.split("=", 1)
                dados[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return dados


def _chats(banco):
    con = sqlite3.connect(f"file:{banco}?mode=ro", uri=True, timeout=5)
    try:
        return [r[0] for r in con.execute(
            f"select telegram_chat_id from usuarios where ativo=1 and telegram_chat_id is not null "
            f"and papel in ({','.join('?' * len(PAPEIS))})", PAPEIS)]
    finally:
        con.close()


def ias_fora(eventos, erros):
    """Avisa a equipe que o incidente ficou sem análise de IA. Nunca levanta exceção."""
    try:
        agora = time.time()
        try:
            if agora - float(CONTROLE.read_text()) < INTERVALO:
                log.info("aviso de IA fora já enviado há menos de %d min; não repete", INTERVALO // 60)
                return
        except (OSError, ValueError):
            pass
        env = _env()
        token, banco = env.get("TELEGRAM_TOKEN"), env.get("SENNAGUARD_BANCO")
        if not token or not banco:
            log.warning("aviso de IA fora: TELEGRAM_TOKEN/SENNAGUARD_BANCO ausentes em %s", ENV)
            return
        problemas = "\n".join(f"• {escape(e['nome'])}" for e in eventos[:5])
        texto = (f"⚠️ <b>Análise de IA indisponível</b>\n"
                 f"Host <b>{escape(eventos[0]['host'])}</b>: nenhuma IA (Groq/Gemini) respondeu.\n"
                 f"{problemas}\n\nVerifique o incidente manualmente no Zabbix/SennaGuard.")
        enviados = 0
        for chat in _chats(banco):
            for i, espera in enumerate((0, 2, 5)):  # a rede da escola às vezes derruba o TLS por segundos
                time.sleep(espera)
                try:
                    req = urllib.request.Request(
                        f"https://api.telegram.org/bot{token}/sendMessage",
                        data=json.dumps({"chat_id": chat, "text": texto, "parse_mode": "HTML"}).encode(),
                        headers={"Content-Type": "application/json"})
                    urllib.request.urlopen(req, timeout=15).read()
                    enviados += 1
                    break
                except urllib.error.HTTPError as e:  # recusa do Telegram (ex.: bot bloqueado): não repete
                    log.warning("aviso de IA fora: Telegram recusou %s: %s", chat, e)
                    break
                except Exception as e:
                    log.warning("aviso de IA fora: falha ao enviar para %s (tentativa %d): %s", chat, i + 1, e)
        CONTROLE.parent.mkdir(parents=True, exist_ok=True)
        CONTROLE.write_text(str(agora))
        log.warning("aviso de IA fora enviado no Telegram para %d pessoa(s). Erros: %s", enviados, erros)
    except Exception:
        log.exception("falha no aviso de IA fora")
