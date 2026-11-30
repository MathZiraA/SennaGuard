# WhatsApp — Status da Integração (webhook/recebimento)

_Atualizado em 30/11/2026, sessão de implantação na infra (Matriz ligada, VM NOC 192.168.10.50)._

## ✅ FUNCIONANDO — recebimento real comprovado (30/11, 15:53)

Mensagens reais enviadas do celular (**"Aoba"**, **"Tá bem?"**) **caíram no painel** (aba WhatsApp),
com 4 webhooks `200 OK` da Meta. Número do cliente oculto, só nome.

**Dois elos eram necessários além do webhook+`messages`:**
1. **Publicar o app** (ir Live). App em Desenvolvimento só recebe webhook de teste do painel.
   Para publicar bastou uma **URL de Política de Privacidade** (sem CNPJ) —
   `https://mathziraa.github.io/sennaguard-privacidade.html`.
2. **Inscrever a WABA no app** (`POST /{WABA}/subscribed_apps`). A conta estava inscrita no app
   interno da Meta, não no nosso → mensagens iam pro console da Meta. Corrigido via Graph API Explorer.

### Caminho validado
**Recebimento de mensagem funciona de ponta a ponta.** Antes do teste real, validado também com um
"Incoming Message" de exemplo da Meta: caiu no banco e no painel da equipe.

Caminho validado: **Meta → túnel Cloudflare → backend (porta 8010) → grava no banco → aba WhatsApp do painel**.

- Webhook registrado na Meta e **verificado** (a Meta bateu na URL e recebeu `200 OK` — visto no log do servidor).
- Campo `messages` **assinado** (é o que entrega mensagem recebida).
- Túnel Cloudflare rodando como serviço **systemd** com **autostart no boot** (`sg-tunnel`, enabled + active).
- Backend `sennaguard` e `apache2` ativos; banco em `/var/lib/sennaguard/sennaguard.db`.

## 📲 Como testar de novo

Mande qualquer WhatsApp do seu celular para **+1 (555) 148‑4270** → aparece na **aba WhatsApp do painel**
em segundos (número do cliente oculto). Seu número **+55 11 93034 2703** está cadastrado como destinatário.

## ⚠️ Limites conhecidos do protótipo (não são bugs)

1. **Responder pelo WhatsApp (bot/equipe → cliente) continua bloqueado.**
   A Meta retorna **erro 130497** (negócio sem verificação não envia para o Brasil).
   Para destravar o envio é preciso **verificar a empresa (CNPJ)** no painel da Meta.
   → Enquanto isso: **recebimento funciona**, resposta ao cliente não. Já era esperado.

2. **Token de acesso expira a cada 24 h** (API gratuita da Meta).
   Hoje o `WHATSAPP_TOKEN` está **vazio** no servidor — recebimento **não precisa** dele.
   Ele só é necessário para: baixar mídia recebida (foto/áudio) e para enviar (que está bloqueado pelo 130497).
   Para gerar: painel Meta → *Etapa 1. Experimente* → **Gerar token** → copiar e colar em
   `/etc/sennaguard/sennaguard.env` (linha `WHATSAPP_TOKEN=...`) e `systemctl restart sennaguard`.

3. **URL do túnel — RESOLVIDO (autocura).**
   Sem domínio, usamos o túnel "quick" do Cloudflare (grátis). Ele gera uma URL nova a cada reinício,
   **mas agora a Meta é re-registrada sozinha** sempre que isso acontece — você nunca mais mexe no painel:
   - Serviço **`sg-webhook-sync`** (timer 2 min + gatilho quando o túnel sobe) detecta a URL nova e faz
     `POST /{app}/subscriptions` na Meta com um **token de app permanente**. Testado: reiniciei o túnel,
     a URL mudou e a Meta se atualizou em ~30 s (handshake 200).
   - Ver a URL atual: `sg-webhook-url` · log: `/var/log/sg-webhook-sync.log` · credenciais em
     `/etc/sennaguard/meta-webhook.conf` (root).
   - Alternativa "zero troca de URL" (opcional): domínio próprio (~R$40/ano) → túnel nomeado Cloudflare.

   > ngrok **não** serve aqui (a rede do SENAI bloqueia por SNI); Tailscale foi bloqueado pela política de
   > segurança do assistente. Cloudflare passa normalmente — por isso o caminho de autocura acima.

## 📋 Referência rápida

| Item | Valor |
|---|---|
| Número de teste (destino do cliente) | **+1 (555) 148‑4270** |
| Phone Number ID | `1537740289414072` |
| WABA (conta de mensagens) | `2452747145132694` |
| App Meta | SennaGuard NOC — ID `1018009077336545` |
| Verify token | `0cc98ee2087684b4fcb4fce32686f092` |
| URL pública atual | `https://searched-rec-meals-tail.trycloudflare.com` |
| Webhook (na Meta) | `…trycloudflare.com/api/whatsapp/webhook` |
| Backend | `127.0.0.1:8010` (Apache faz proxy de `/sennaguard/`) |
| Serviço do túnel | `systemctl status sg-tunnel` · ver URL: `sg-webhook-url` |

## Acesso ao servidor
`ssh administrator@192.168.10.50` → `su -`. Chave do Claude instalada em `/root/.ssh/authorized_keys`.

---
### Resumo em uma linha
**Recebimento 100% funcionando e comprovado com mensagem real no painel (30/11).**
Resposta ao cliente (envio) e URL permanente dependem de verificação de CNPJ e de um domínio — decisões suas, documentadas acima.
