import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowsLeftRight, CaretLeft, CheckCircle, EyeSlash, IdentificationCard, Lightning, PaperPlaneRight, Ticket, UserCirclePlus, WhatsappLogo } from '@phosphor-icons/react'
import { Loader2 } from 'lucide-react'
import { api, useApi, type WaConversa, type WaConversaDetalhe, type WaEstado } from '../lib/api'
import { desde, hora } from '../lib/fmt'
import { useSessao } from '../lib/sessao'
import { Botao, Card, Carregando, Led, Vazio } from '../components/ui'
import Modal from '../components/Modal'

const ESTADO: Record<WaEstado, { rotulo: string; cor: string }> = {
  triagem: { rotulo: 'Triagem', cor: 'var(--color-tinta-3)' },
  fila: { rotulo: 'Na fila', cor: 'var(--color-media)' },
  atendimento: { rotulo: 'Em atendimento', cor: 'var(--color-fibra)' },
  concluida: { rotulo: 'Concluída', cor: 'var(--color-led)' },
}
const FILTROS: { v: string; r: string }[] = [
  { v: 'ativas', r: 'Ativas' }, { v: 'fila', r: 'Na fila' }, { v: 'atendimento', r: 'Em atendimento' },
  { v: 'concluida', r: 'Concluídas' }, { v: 'todas', r: 'Todas' },
]

const FILLERS = ['oi', 'ola', 'olá', 'opa', 'eai', 'bom dia', 'boa tarde', 'boa noite', 'socorro', 'ajuda', 'teste', 'tá bem', 'ta bem', 'tudo bem', 'sim', 'nao', 'não', 'ok']
// Um nome "de verdade": tem letras, não é saudação/filler nem termina em pontuação. Senão mostramos "Contato (sem nome)".
function nomeValido(n: string | null | undefined) {
  const t = (n ?? '').trim()
  if (t.length < 3 || '?!.,'.includes(t.slice(-1)) || FILLERS.includes(t.toLowerCase())) return false
  return /[a-zA-ZÀ-ÿ]{2,}/.test(t)
}
function nomeExibido(c: { nome: string | null; estado: WaEstado }) {
  if (nomeValido(c.nome)) return c.nome as string
  return c.estado === 'triagem' ? 'Novo contato (triagem)' : 'Contato (sem nome)'
}

const PRESETS: { rotulo: string; texto: string }[] = [
  { rotulo: 'Saudação', texto: 'Olá! Aqui é o atendimento do SennaGuard NOC. Como posso ajudar?' },
  { rotulo: 'Pedir detalhes', texto: 'Pode me descrever melhor o que está acontecendo e desde quando começou?' },
  { rotulo: 'Estou verificando', texto: 'Já estou verificando isso por aqui. Um momento, por favor. 🔎' },
  { rotulo: 'Número do ticket', texto: 'Registrei seu atendimento no nosso sistema. O número do seu ticket é {ticket} — pode acompanhar por ele. 📋' },
  { rotulo: 'Encerrar', texto: 'Posso ajudar em mais alguma coisa? Se estiver tudo certo, vou concluir este atendimento por aqui. Obrigado! 🙂' },
]

function IconeAcao({ title, onClick, disabled, children }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" title={title} onClick={onClick} disabled={disabled}
      className="grid size-8 shrink-0 place-items-center rounded-lg border border-fio text-tinta-2 transition-colors hover:bg-realce hover:text-tinta disabled:opacity-50">
      {children}
    </button>
  )
}

function diaLabel(ts: number) {
  const d = new Date(ts * 1000), hoje = new Date(), ontem = new Date()
  ontem.setDate(hoje.getDate() - 1)
  if (d.toDateString() === hoje.toDateString()) return 'Hoje'
  if (d.toDateString() === ontem.toDateString()) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...(d.getFullYear() !== hoje.getFullYear() ? { year: '2-digit' } : {}) })
}

export default function Whatsapp() {
  const { dados: conversas, erro, recarregar } = useApi<WaConversa[]>('/api/whatsapp/conversas', 20000, ['whatsapp'])
  const { dados: estado } = useApi<{ ativo: boolean; recebimento?: boolean; envio?: boolean }>('/api/whatsapp/estado')
  const [params, setParams] = useSearchParams()
  const [filtro, setFiltro] = useState('ativas')
  const sel = params.get('c')
  if (!conversas) return <Carregando erro={erro} onTentar={recarregar} />

  const visiveis = conversas.filter(c =>
    filtro === 'todas' ? true
      : filtro === 'ativas' ? c.estado !== 'concluida'
        : c.estado === filtro)
  const naFila = conversas.filter(c => c.estado === 'fila').length

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo-pagina flex items-center gap-2"><WhatsappLogo weight="fill" className="text-fibra" />WhatsApp</h1>
          <p className="mt-1 text-tinta-3">Conversas dos clientes num número único. O primeiro da equipe assume; dá para transferir e concluir.</p>
        </div>
        {naFila > 0 && <span className="inline-flex items-center gap-2 rounded-full border border-media/30 bg-media/[0.08] px-3 py-1.5 text-[12.5px] font-medium"><Led cor="var(--color-media)" pulsa />{naFila} na fila</span>}
      </div>

      {estado && estado.recebimento === false && (
        <div className="rounded-xl border border-media/30 bg-media/[0.08] px-4 py-3 text-[12.5px] text-tinta-2">
          O recebimento do WhatsApp ainda não está no ar no servidor (defina <code className="num">WHATSAPP_PHONE_ID</code> e <code className="num">WHATSAPP_VERIFY_TOKEN</code> e registre o webhook na Meta). As conversas aparecem aqui assim que o webhook estiver ativo.
        </div>
      )}
      {estado && estado.recebimento !== false && estado.envio === false && (
        <div className="rounded-xl border border-fibra/25 bg-fibra/[0.07] px-4 py-3 text-[12.5px] text-tinta-2">
          <span className="font-medium text-tinta">Recebimento ativo.</span> As mensagens dos clientes chegam aqui normalmente. As respostas ao cliente pelo WhatsApp estão desativadas (dependem do <code className="num">WHATSAPP_TOKEN</code> e da verificação da conta na Meta) — registre o atendimento pelos tickets.
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {FILTROS.map(f => (
          <button key={f.v} onClick={() => setFiltro(f.v)}
            className={`pilula-x h-7 rounded-md px-3 text-[12px] font-medium transition-colors ${filtro === f.v ? 'bg-ativo text-tinta' : 'text-tinta-3 hover:bg-realce hover:text-tinta'}`}>
            {f.r}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* Lista: no celular some quando uma conversa está aberta */}
        <div className={sel ? 'hidden md:block' : 'block'}>
          {visiveis.length === 0
            ? <Vazio icone={<WhatsappLogo weight="fill" />}>Nenhuma conversa {filtro === 'concluida' ? 'concluída' : 'por aqui'} ainda.</Vazio>
            : (
              <Card className="sem-lift !p-0">
                <ul className="max-h-[70vh] overflow-y-auto">
                  {visiveis.map(c => {
                    const ativa = String(c.id) === sel
                    const e = ESTADO[c.estado]
                    return (
                      <li key={c.id} className="border-b border-fio last:border-0">
                        <button onClick={() => setParams({ c: String(c.id) })}
                          className={`linha-hover flex w-full flex-col gap-1 px-4 py-3 text-left ${ativa ? 'bg-ativo' : ''}`}>
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium">{nomeExibido(c)}</span>
                            <span className="num ml-auto shrink-0 text-[10.5px] text-tinta-4">{c.ultima ? desde(c.ultima.em) : desde(c.criado_em)}</span>
                          </span>
                          <span className="flex items-center gap-2 text-[11.5px] text-tinta-3">
                            <Led cor={e.cor} pulsa={c.estado === 'fila'} />{e.rotulo}
                            {c.unidade && <span className="truncate">· {c.unidade}</span>}
                          </span>
                          {c.ultima && <span className="truncate text-[12px] text-tinta-3">{c.ultima.direcao === 'saida' ? 'Você: ' : c.ultima.direcao === 'sistema' ? '' : ''}{c.ultima.texto}</span>}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </Card>
            )}
        </div>

        {/* Conversa */}
        <div className={sel ? 'block' : 'hidden md:block'}>
          {sel
            ? <Conversa id={Number(sel)} onVoltar={() => setParams({})} onMudou={recarregar} />
            : <div className="grid h-full min-h-[320px] place-items-center rounded-2xl border border-dashed border-fio-forte text-tinta-3">
                <div className="flex flex-col items-center gap-2 text-[13px]"><WhatsappLogo size={30} className="text-tinta-4" />Escolha uma conversa à esquerda.</div>
              </div>}
        </div>
      </div>
    </div>
  )
}

function statusTexto(s: string | null) {
  if (!s) return ''
  if (s.startsWith('falha')) return s.replace('falha:', 'falhou:')
  return { enviando: 'enviando…', aceita: 'enviada', sent: 'enviada', delivered: 'entregue', read: 'lida' }[s] ?? s
}

function Conversa({ id, onVoltar, onMudou }: { id: number; onVoltar: () => void; onMudou: () => void }) {
  const { eu } = useSessao()
  const [c, setC] = useState<WaConversaDetalhe | null>(null)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [transferir, setTransferir] = useState(false)
  const [editar, setEditar] = useState(false)
  const [novoTicket, setNovoTicket] = useState(false)
  const [menuPreset, setMenuPreset] = useState(false)
  const caixa = useRef<HTMLTextAreaElement>(null)
  const fim = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const carregar = () => api<WaConversaDetalhe>(`/api/whatsapp/conversas/${id}`).then(setC).catch(() => {})
    carregar()
    window.addEventListener('sg:whatsapp', carregar)
    return () => window.removeEventListener('sg:whatsapp', carregar)
  }, [id])
  const nMsg = c?.mensagens.length ?? 0
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest' }) }, [nMsg])

  const agir = async (url: string, corpo?: object) => {
    setOcupado(true); setErro('')
    try { setC(await api<WaConversaDetalhe>(url, { method: 'POST', body: corpo ? JSON.stringify(corpo) : undefined })); onMudou(); return true }
    catch (e) { setErro((e as Error).message); return false } finally { setOcupado(false) }
  }
  const responder = async (e: FormEvent) => {
    e.preventDefault()
    if (ocupado || !texto.trim()) return
    if (await agir(`/api/whatsapp/conversas/${id}/responder`, { texto })) setTexto('')
  }
  const usarPreset = (p: { texto: string }) => {
    setTexto(p.texto.replace('{ticket}', c?.ultimo_ticket || '____'))
    setMenuPreset(false)
    setTimeout(() => caixa.current?.focus(), 0)
  }
  if (!c) return <div className="grid h-40 place-items-center text-tinta-3"><Loader2 className="size-5 animate-spin" /></div>
  const e = ESTADO[c.estado]
  const semDono = !c.responsavel

  return (
    <Card className="sem-lift flex max-h-[82vh] min-h-[62vh] flex-col !p-0">
      {/* Cabeçalho enxuto: nome + estado numa linha, ações como ícones */}
      <div className="flex items-center gap-2 border-b border-fio px-3 py-2.5 sm:px-4">
        <button onClick={onVoltar} className="grid size-8 shrink-0 place-items-center rounded-lg text-tinta-2 hover:bg-realce md:hidden"><CaretLeft size={18} /></button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{nomeExibido(c)}</span>
            <button onClick={() => setEditar(true)} title={nomeValido(c.nome) ? 'Editar contato' : 'Identificar contato'}
              className="grid size-6 shrink-0 place-items-center rounded-md text-tinta-4 transition-colors hover:bg-realce hover:text-tinta"><IdentificationCard size={15} /></button>
          </div>
          <div className="flex items-center gap-x-1.5 truncate text-[11px] text-tinta-4">
            <span className="inline-flex shrink-0 items-center gap-1 font-medium" style={{ color: e.cor }}><Led cor={e.cor} pulsa={c.estado === 'fila'} />{e.rotulo}</span>
            {c.unidade && <span className="truncate">· {c.unidade}</span>}
            {c.responsavel_nome && <span className="truncate">· {c.responsavel_nome}</span>}
            <span className="shrink-0" title="O número do cliente fica oculto para a equipe"><EyeSlash size={11} /></span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {semDono && c.estado !== 'concluida' && <Botao variante="primario" disabled={ocupado} onClick={() => agir(`/api/whatsapp/conversas/${id}/assumir`)}><UserCirclePlus />Assumir</Botao>}
          <IconeAcao title="Abrir ticket para o cliente" disabled={ocupado} onClick={() => setNovoTicket(true)}><Ticket size={17} /></IconeAcao>
          {c.estado !== 'concluida' && <IconeAcao title="Transferir conversa" disabled={ocupado} onClick={() => setTransferir(true)}><ArrowsLeftRight size={17} /></IconeAcao>}
          {c.estado !== 'concluida' && <IconeAcao title="Concluir atendimento" disabled={ocupado} onClick={() => agir(`/api/whatsapp/conversas/${id}/concluir`)}><CheckCircle size={17} /></IconeAcao>}
        </div>
      </div>

      {/* Mensagens: agrupadas por lado como no WhatsApp (nome 1x no topo, hora 1x no fim do grupo) */}
      <ol className="flex flex-1 flex-col overflow-y-auto px-3 py-4 sm:px-5">
        {c.mensagens.map((m, i) => {
          const prev = c.mensagens[i - 1], next = c.mensagens[i + 1]
          const dia = (t: number) => new Date(t * 1000).toDateString()
          const novoDia = !prev || dia(prev.em) !== dia(m.em)
          if (m.direcao === 'sistema')
            return (
              <li key={m.seq} className="my-2.5 flex items-center gap-3 text-[11px] text-tinta-4">
                <span className="h-px flex-1 bg-fio" /><span className="px-1 text-center">{m.texto} · {hora(m.em)}</span><span className="h-px flex-1 bg-fio" />
              </li>
            )
          const saida = m.direcao === 'saida'
          const agrupa = !!prev && prev.direcao === m.direcao && !novoDia && m.em - prev.em < 300
          const fimGrupo = !next || next.direcao !== m.direcao || dia(next.em) !== dia(m.em) || next.em - m.em >= 300
          const cantos = saida
            ? `${agrupa ? 'rounded-tr-md ' : ''}${fimGrupo ? '' : 'rounded-br-md'}`
            : `${agrupa ? 'rounded-tl-md ' : ''}${fimGrupo ? '' : 'rounded-bl-md'}`
          const falhou = saida && m.status?.startsWith('falha')
          return (
            <Fragment key={m.seq}>
              {novoDia && (
                <li className="my-3 flex justify-center"><span className="rounded-full bg-painel-alto px-2.5 py-0.5 text-[10.5px] text-tinta-3">{diaLabel(m.em)}</span></li>
              )}
              <li className={`flex flex-col ${saida ? 'items-end' : 'items-start'} ${agrupa ? 'mt-0.5' : 'mt-3'}`}>
                {!agrupa && <span className="mb-1 px-1 text-[11px] text-tinta-4">{saida ? (m.autor_nome ?? 'Equipe') : nomeExibido(c)}</span>}
                <div className={`max-w-[82%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 leading-relaxed text-tinta ${saida ? 'bg-fibra/15' : 'bg-painel-alto'} ${cantos}`}>{m.texto}</div>
                {fimGrupo && (
                  <span className={`mt-1 px-1 text-[10.5px] ${falhou ? 'text-desastre' : 'text-tinta-4'}`}>{hora(m.em)}{saida && m.status ? ` · ${statusTexto(m.status)}` : ''}</span>
                )}
              </li>
            </Fragment>
          )
        })}
        <div ref={fim} />
      </ol>

      {/* Resposta */}
      <div className="border-t border-fio p-3">
        {c.estado === 'concluida'
          ? <p className="py-1 text-center text-[12px] text-tinta-3">Conversa concluída. Se o cliente escrever de novo, ela reabre na fila.</p>
          : !c.janela_aberta
            ? <p className="py-1 text-center text-[12px] text-tinta-3">A janela de 24h fechou. Só é possível responder depois que o cliente enviar uma nova mensagem.</p>
            : (
              <form onSubmit={responder} className="relative flex flex-col gap-2">
                {menuPreset && (
                  <div className="absolute bottom-full left-0 z-10 mb-2 w-full max-w-md overflow-hidden rounded-xl border border-fio-forte bg-painel shadow-lg">
                    <div className="flex items-center justify-between border-b border-fio px-3 py-1.5 text-[11px] text-tinta-3"><span>Mensagens prontas</span><span className="text-tinta-4">Esc fecha</span></div>
                    <ul className="max-h-60 overflow-y-auto">
                      {PRESETS.map(p => (
                        <li key={p.rotulo} className="border-b border-fio last:border-0">
                          <button type="button" onClick={() => usarPreset(p)} className="linha-hover flex w-full flex-col gap-0.5 px-3 py-2 text-left">
                            <span className="text-[12.5px] font-medium">{p.rotulo}</span>
                            <span className="truncate text-[11.5px] text-tinta-3">{p.texto.replace('{ticket}', c.ultimo_ticket || '#…')}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <textarea ref={caixa} rows={2} value={texto} maxLength={4000}
                  onChange={ev => { const v = ev.target.value; setTexto(v); setMenuPreset(v === '/') }}
                  onKeyDown={ev => {
                    if (ev.key === 'Escape') { setMenuPreset(false); return }
                    if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) { ev.preventDefault(); if (!menuPreset) responder(ev) }
                  }}
                  placeholder="Responder ao cliente pelo WhatsApp…  (digite / para mensagens prontas)"
                  className="w-full resize-none rounded-lg border border-fio bg-fenda px-3 py-2 text-tinta placeholder:text-tinta-4 focus:border-fibra/60 focus:outline-none" />
                {erro && <p className="text-[12px] text-desastre">{erro}</p>}
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setMenuPreset(v => !v)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-tinta-3 transition-colors hover:bg-realce hover:text-tinta"><Lightning size={13} />Mensagens prontas</button>
                  <Botao type="submit" variante="primario" className="ml-auto" disabled={ocupado || !texto.trim()}><PaperPlaneRight />Enviar</Botao>
                </div>
              </form>
            )}
      </div>

      <Modal aberto={transferir} onClose={() => setTransferir(false)} titulo="Transferir conversa" descricao="Escolha quem assume este atendimento.">
        <Transferir atual={c.responsavel} meuId={eu?.id} onEscolher={async alvo => { setTransferir(false); await agir(`/api/whatsapp/conversas/${id}/transferir`, { para: alvo }) }} />
      </Modal>

      <Modal aberto={editar} onClose={() => setEditar(false)} titulo="Identificar contato" descricao="O número do cliente fica oculto — aqui você dá um nome (e unidade) à conversa.">
        <ContatoForm nome={nomeValido(c.nome) ? (c.nome ?? '') : ''} unidade={c.unidade ?? ''}
          onSalvar={async (nome, unidade) => { setEditar(false); await agir(`/api/whatsapp/conversas/${id}/contato`, { nome, unidade }) }} />
      </Modal>

      <Modal aberto={novoTicket} onClose={() => setNovoTicket(false)} titulo="Abrir ticket para o cliente" descricao="Abre um ticket no lugar do cliente (quando ele pediu pelo WhatsApp e esqueceu). O número fica na conversa e na mensagem pronta.">
        <TicketForm onCriar={async dados => { setNovoTicket(false); await agir(`/api/whatsapp/conversas/${id}/ticket`, dados) }} />
      </Modal>
    </Card>
  )
}

function Transferir({ atual, meuId, onEscolher }: { atual: number | null; meuId?: number; onEscolher: (id: number) => void }) {
  const { dados: equipe } = useApi<{ id: number; nome: string; papel: string }[]>('/api/whatsapp/equipe')
  if (!equipe) return <div className="grid h-24 place-items-center text-tinta-3"><Loader2 className="size-5 animate-spin" /></div>
  return (
    <ul className="flex flex-col gap-1">
      {equipe.filter(m => m.id !== atual).map(m => (
        <li key={m.id}>
          <button onClick={() => onEscolher(m.id)} className="linha-hover flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left">
            <span className="grid size-8 place-items-center rounded-full bg-painel-alto text-[12px] font-semibold text-tinta-2">{m.nome.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{m.nome}{m.id === meuId && <span className="text-tinta-3"> (você)</span>}</span>
              <span className="text-[11px] text-tinta-3">{m.papel}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const CAMPO = 'w-full rounded-lg border border-fio bg-fenda px-3 py-2 text-tinta placeholder:text-tinta-4 focus:border-fibra/60 focus:outline-none'

function ContatoForm({ nome, unidade, onSalvar }: { nome: string; unidade: string; onSalvar: (nome: string, unidade: string) => void }) {
  const [n, setN] = useState(nome)
  const [u, setU] = useState(unidade)
  return (
    <form onSubmit={e => { e.preventDefault(); if (n.trim().length >= 2) onSalvar(n.trim(), u.trim()) }} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">Nome do contato
        <input value={n} onChange={e => setN(e.target.value)} maxLength={60} autoFocus placeholder="Ex.: Ana Souza" className={CAMPO} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">Unidade / setor <span className="text-tinta-4">(opcional)</span>
        <input value={u} onChange={e => setU(e.target.value)} maxLength={60} placeholder="Ex.: Financeiro — Filial" className={CAMPO} />
      </label>
      <Botao type="submit" variante="primario" className="self-end" disabled={n.trim().length < 2}><CheckCircle />Salvar</Botao>
    </form>
  )
}

const CATS: [string, string][] = [['sem_acesso', 'Sem acesso'], ['lentidao', 'Lentidão'], ['instavel', 'Instável / caindo'], ['outro', 'Outro']]
const IMPS: [string, string][] = [['um_pc', 'Um computador'], ['setor', 'Um setor'], ['filial', 'A Filial inteira']]

function TicketForm({ onCriar }: { onCriar: (d: { titulo: string; descricao: string; categoria: string; impacto: string }) => void }) {
  const [titulo, setTitulo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [categoria, setCategoria] = useState('outro')
  const [impacto, setImpacto] = useState('um_pc')
  const ok = titulo.trim().length >= 4 && descricao.trim().length >= 6
  return (
    <form onSubmit={e => { e.preventDefault(); if (ok) onCriar({ titulo: titulo.trim(), descricao: descricao.trim(), categoria, impacto }) }} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">Título
        <input value={titulo} onChange={e => setTitulo(e.target.value)} maxLength={120} autoFocus placeholder="Ex.: Internet lenta no setor financeiro" className={CAMPO} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">O que está acontecendo
        <textarea value={descricao} onChange={e => setDescricao(e.target.value)} rows={3} maxLength={4000} placeholder="Descreva o problema que o cliente relatou…" className={`${CAMPO} resize-none`} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">Tipo
          <select value={categoria} onChange={e => setCategoria(e.target.value)} className={CAMPO}>{CATS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-[12.5px] text-tinta-2">Afeta
          <select value={impacto} onChange={e => setImpacto(e.target.value)} className={CAMPO}>{IMPS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
        </label>
      </div>
      <Botao type="submit" variante="primario" className="self-end" disabled={!ok}><Ticket />Abrir ticket</Botao>
    </form>
  )
}
