import type { RecordView } from './journal.js'
import { authorizedOrigin } from './probes.js'
import { validProject } from './sources.js'
import { script, styles } from './visual.js'
import type { Workspace } from './workspace.js'

const menu = new Map([
  ['home', 'Panorama'],
  ['activities', 'Minhas atividades'],
  ['suites', 'Automações'],
  ['runs', 'Execuções'],
  ['investigations', 'Investigações'],
  ['agents', 'Agentes'],
  ['reports', 'Relatórios'],
  ['repos', 'Repositórios'],
  ['connections', 'Integrações'],
])
const symbols = [
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  'M3 6l2 2 4-4 M12 6h9 M3 16l2 2 4-4 M12 16h9',
  'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  'M4 6v5h5 M4 11a8 8 0 1 1 1 6 M12 7v6l3 2',
  'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  'M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4',
  'M5 3h10l4 4v14H5z M9 11h6 M9 15h6',
  'M6 4v16m0-6q12 0 12-10 M9 4a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 4a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  'M9 15l6-6 M8 10l-4 4a4 4 0 0 0 6 6l4-4 M16 14l4-4a4 4 0 0 0-6-6l-4 4',
]
const esc = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const svg = (line: string) =>
  `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${line}"/></svg>`
const labels = new Map(
  Object.entries({
    success: 'Passou',
    passed: 'Aprovado',
    failed: 'Falha',
    unknown: 'Inconclusivo',
    running: 'Em execução',
    paused: 'Em pausa',
    interrupted: 'Interrompido',
    cancelled: 'Cancelado',
    error: 'Erro',
    pending: 'Pendente',
  }),
)
const badge = (state: string) =>
  `<span class="badge ${esc(state)}">${esc(labels.get(state) ?? state)}</span>`
const link = (view: string, text: string, cls = 'link') =>
  `<a class="${cls}" href="?view=${view}">${text}</a>`
const section = (title: string, body: string) => `<section><h2>${title}</h2>${body}</section>`
const heading = (title: string, caption: string, actions = '') =>
  `<div class="row head"><div><h1>${title}</h1><small>${caption}</small></div>${actions}</div>`
function paragraphs(lines: string[]) {
  return lines
    .map((line) => {
      const tone = line.startsWith('Texto do chamado:')
        ? 'finding'
        : line.startsWith('Observado:')
          ? 'result'
          : line.startsWith('Parecer:')
            ? 'verdict'
            : ''
      return '<p class="' + tone + '">' + esc(line) + '</p>'
    })
    .join('')
}
const form = (key: string, id: string, op: string, [label, body = '', cls = '']: string[]) =>
  `<form method="post" action="/"><input type="hidden" name="csrf" value="${key}"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="op" value="${op}">${body}<button class="${cls}">${label}</button></form>`
const localTime = (iso: string) => new Date(iso).toLocaleString('pt-BR')
const empty = '<p>Nenhum registro disponível.</p>'
const sync = (key: string) => form(key, '', 'sync', ['Sincronizar'])
type Props = { space: Workspace; key: string; id: string; view: string; params: URLSearchParams }

function board({ space }: Props) {
  const history = space.journal.recent()
  return (
    space.snapshot.tickets
      .map((ticket) => {
        const last = history.find((run) => run.item === ticket.id)
        const state =
          last && space.journal.matches(last.id, space.signature(ticket))
            ? space.status(last.id, last.state)
            : 'pending'
        return link(
          'ticket&id=' + ticket.id,
          `<div><b>${esc(ticket.title)}</b><small>Zoho Sprints · #${esc(ticket.id)} · ${ticket.acceptanceCriteria.length} critérios</small></div>${badge(state)}`,
          'entry ticket',
        )
      })
      .join('') || '<p>Nenhum chamado disponível. Confira as fontes em Integrações.</p>'
  )
}

function history(props: Props) {
  const { space, view } = props
  return (
    space.journal
      .recent()
      .filter((run) => view !== 'reports' || ['failed', 'passed', 'unknown'].includes(run.state))
      .map((run) =>
        link(
          'flow&id=' + run.id,
          `<div><b>${esc(run.title)}</b><small>#${run.item} · ${esc(run.client)} · ${localTime(run.time)}</small></div>${badge(space.status(run.id, run.state))}`,
          'entry',
        ),
      )
      .join('') || '<p>Inicie um fluxo em Minhas atividades para acompanhar o trabalho aqui.</p>'
  )
}

function projects(space: Workspace) {
  return (
    space.profile.sources.projects
      .filter(validProject)
      .map((project) => {
        const runs = space.snapshot.pipelines.filter((run) => run.project === project)
        const cells = runs
          .toReversed()
          .map(
            (run) => `<i class="${esc(run.status)}" title="#${run.id} · ${esc(run.status)}"></i>`,
          )
          .join('')
        return link(
          'runs&project=' + encodeURIComponent(project),
          `<b>${esc(project)}</b><span class="matrix" aria-label="${runs.length} pipelines">${cells}</span>${badge(runs[0]?.status ?? 'Sem dados')}`,
          'entry suite',
        )
      })
      .join('') || empty
  )
}
function dashboard(props: Props) {
  const { space, key } = props
  const alerts = space.snapshot.gaps
  return (
    heading(esc(space.profile.product), 'Última leitura · ' + localTime(space.updated), sync(key)) +
    (alerts.length ? link('connections', 'Fontes indisponíveis · Ver detalhes') : '') +
    section(
      'Saúde das automações',
      '<p>GitLab · Até 10 pipelines por projeto, do mais antigo ao mais recente.</p>' +
        projects(space),
    ) +
    `<div class="columns">${section('Minhas atividades', board(props) + link('activities', 'Todos os chamados →'))}${section('Investigações recentes', history(props))}</div>`
  )
}
function pipelines({ space, params }: Props) {
  const filter = params.get('project')
  const runs = space.snapshot.pipelines.filter((run) => !filter || run.project === filter)
  const content = runs
    .map(
      (run) =>
        `<div class="entry"><div><b>${esc(run.project)} · #${run.id}</b><small>${esc(run.ref)} · ${esc(run.sha.slice(0, 10))} · ${localTime(run.updated)}</small></div>${badge(run.status)}</div>`,
    )
    .join('')
  return (
    heading(
      'Execuções',
      'O SHA identifica o projeto do pipeline. A versão do produto é informada no escopo.',
      filter ? link('runs', 'Ver todas') : '',
    ) + section('Pipelines do GitLab', content || empty)
  )
}
function start(props: Props) {
  const { space, id, key } = props
  if (space.active) return link('flow&id=' + space.active.id, 'Acompanhar execução em curso →')
  const advisor = space.options.allowAssistant
  const selection = advisor
    ? '<label>Executor<select name="client"><option value="local">Somente verificações locais</option><option value="claude">Claude Code + verificações</option><option value="codex">Codex + verificações</option></select></label><p>Ao escolher IA, o cliente recebe título, descrição, critérios e alterações. Use apenas dados autorizados.</p>'
    : '<input type="hidden" name="client" value="local"><p>Verificações locais · IA desativada</p>'
  return form(key, id, 'start', [
    'Executar fluxo completo de QA',
    selection + `<input type="hidden" name="snapshot" value="${space.updated}">`,
    'primary',
  ])
}
function target(space: Workspace) {
  try {
    return authorizedOrigin(space.profile.base)
  } catch {
    return 'Origem inválida · Verifique o perfil'
  }
}
function detail(props: Props) {
  const { space, id } = props
  const ticket = space.snapshot.tickets.find((item) => item.id === id)
  const scope = space.profile.scopes.find((item) => item.id === id)
  if (!ticket || !scope) return link('activities', 'Chamado indisponível · Voltar às atividades')
  const checks = scope.probes
    .map(
      (item) =>
        `<li>${esc(item.name)}<small>GET ${esc(item.path)} · ${esc(item.field)} = ${esc(item.expected)}</small></li>`,
    )
    .join('')
  const latest = space.journal.recent().find((run) => run.item === id)
  return (
    link('activities', '← Minhas atividades') +
    heading(
      esc(ticket.title),
      'Zoho Sprints · #' + id,
      latest ? link('flow&id=' + latest.id, 'Ver histórico anterior →') : '',
    ) +
    `<div class="split"><div>${section('Descrição do chamado', paragraphs([ticket.description ?? 'Sem descrição']) + '<hr><h3>Critérios de aceitação</h3><ol>' + ticket.acceptanceCriteria.map((value) => '<li>' + esc(value) + '</li>').join('') + '</ol>')}${section('Escopo de leitura', paragraphs([target(space), ...scope.changes])) + section('Verificações autorizadas', checks ? '<ol>' + checks + '</ol>' : '<p>Sem verificações configuradas.</p>')}</div>${section('Fluxo de QA', '<p>' + esc(scope.version || 'Sem versão · Apenas planejamento') + '</p>' + start(props) + '<hr><small>Oito etapas · Nenhuma alteração no Zoho ou no código do produto.</small>')}</div>`
  )
}

function controls({ space, key }: Props, run: RecordView) {
  if (space.active?.id !== run.id)
    return link('download&id=' + run.id, 'Exportar registro', 'button')
  const pause = space.active.paused
  return `<div class="actions">${form(key, run.id, pause ? 'resume' : 'pause', [pause ? 'Retomar' : 'Pausar'])}${form(key, run.id, 'cancel', ['Cancelar'])}</div>`
}
const stages = [
  'Entendimento',
  'Impacto',
  'Cobertura',
  'Cenários',
  'Execução',
  'Reprodução',
  'Revisão',
  'Parecer',
]
function steps(record: RecordView, index: number) {
  return stages
    .map((title, position) => {
      if (position >= record.stages.length) return '<span>' + title + '</span>'
      return link(
        'flow&id=' + record.id + '&step=' + position,
        svg('M4 12l5 5L20 6') + title,
        position === index ? 'selected' : '',
      )
    })
    .join('')
}
function stageBody(props: Props, run: RecordView, index: number) {
  const stage = run.stages[index]
  if (!stage) return section('Preparando verificação', '<p>Aguardando registros.</p>')
  const last = run.stages.length - 1
  const linkStep = (step: number, title: string) =>
    link('flow&id=' + run.id + '&step=' + step, title)
  const prev = index ? linkStep(index - 1, '← Anterior') : ''
  const next = index < last ? linkStep(index + 1, 'Próxima →') : ''
  const draft =
    index === 7
      ? section(
          'Comentário para o Zoho',
          form(props.key, run.id, 'note', [
            'Salvar rascunho local',
            `<p>O texto fica neste computador. Revise antes de compartilhar.</p><textarea aria-label="Comentário" name="note" rows="8" maxlength="4000" required>${esc(run.note || stage.lines.slice(0, -1).join('\n').slice(0, 4000))}</textarea>`,
            'primary',
          ]) + (run.note ? '<small>Rascunho salvo</small>' : ''),
        )
      : ''
  return (
    section(
      esc(stage.title),
      paragraphs(stage.lines) + `<div class="row bottom">${prev}${next}</div>`,
    ) + draft
  )
}
function flow(props: Props) {
  const { space, id, params } = props
  const run = space.journal.read(id)
  if (!run) return link('investigations', 'Registro indisponível · Voltar')
  const state = space.status(id, run.state)
  const index = Number(params.get('step') ?? run.stages.length - 1)
  const count = run.stages.length
  const follow = params.has('step') ? link('flow&id=' + id, 'Ver etapa atual →') : ''
  const alert =
    state === 'error'
      ? '<p>Não foi possível concluir. Confira o perfil, o acesso à CLI e as verificações do laboratório antes de tentar novamente.</p>'
      : ''
  return (
    link('ticket&id=' + run.item, '← Chamado #' + run.item) +
    heading(esc(run.title), esc(run.client) + ' · ' + localTime(run.time), controls(props, run)) +
    `<div class="row">${badge(state)}<small>${count} de 8 etapas</small>${follow}</div>${alert}<div class="work"><section class="stages"><h2>Fluxo de QA</h2><progress value="${count}" max="8"></progress>${steps(run, index)}</section><div>${stageBody(props, run, index)}</div></div>`
  )
}
function connections(space: Workspace, name: string, key: string) {
  return (
    heading(name, 'Consulta manual · ' + localTime(space.updated), sync(key)) +
    section(
      'Zoho Sprints',
      paragraphs([
        'Chamados no escopo · ' + space.profile.sources.ids.join(', '),
        space.snapshot.tickets.length + ' itens lidos.',
      ]),
    ) +
    section('GitLab', projects(space)) +
    section(
      'Diagnóstico',
      paragraphs(
        space.snapshot.gaps.length ? space.snapshot.gaps : ['Sem erros na última leitura.'],
      ),
    )
  )
}
function content(props: Props) {
  const { space, view, key } = props
  const name = menu.get(view) ?? 'Panorama'
  switch (view) {
    case 'activities':
      return (
        heading(name, 'Zoho Sprints · Chamados do escopo', sync(key)) +
        section(
          'Fila de QA',
          '<input type="search" aria-label="Buscar chamado" placeholder="Buscar por título ou código">' +
            board(props) +
            '<p id="missing" hidden>Nenhum resultado para esta busca.</p>',
        ) +
        paragraphs(space.snapshot.gaps)
      )
    case 'ticket':
      return detail(props)
    case 'flow':
      return flow(props)
    case 'repos':
    case 'suites':
      return (
        heading(name, 'Projetos independentes · GitLab', sync(key)) +
        section('Últimas execuções', projects(space))
      )
    case 'runs':
      return pipelines(props)
    case 'agents':
    case 'investigations':
    case 'reports':
      return (
        heading(
          name,
          space.options.allowAssistant
            ? 'Cliente local opcional · Claude Code ou Codex'
            : 'Verificações locais · IA desativada',
          link('activities', 'Minhas atividades →'),
        ) + section('Histórico de QA', history(props))
      )
    case 'connections':
      return connections(space, name, key)
    default:
      return dashboard(props)
  }
}

/** Render one server-side page. External fields are text only. */
export function render(space: Workspace, params: URLSearchParams, key: string) {
  const view = params.get('view') ?? 'home',
    id = params.get('id') ?? ''
  const current = view === 'ticket' ? 'activities' : view === 'flow' ? 'investigations' : view
  const nav = [...menu]
    .map(([page, name], index) =>
      link(page, svg(symbols[index] ?? '') + name, page === current ? 'selected' : ''),
    )
    .join('')
  const live =
    space.active &&
    !space.active.paused &&
    view === 'flow' &&
    space.active.id === id &&
    !params.has('step')
  return `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AXIOM · ${esc(space.profile.product)}</title><style>${styles}</style></head>
 <body><aside><a href="/" class="brand"><svg width="37" height="34" viewBox="0 0 42 38" fill="#65e4c2"><path d="M1 34 17 3q2-3 4 0l5 10-5 5-2.2-4.7L9 34ZM25 21l5-5 10 18h-8ZM11 26l4-4 4 4 15-15 4 4-19 19Z"/></svg>AXIOM</a><strong>${esc(space.profile.product)}</strong><nav>${nav}</nav></aside>
 <header><button id="menu" aria-label="Menu">${svg('M3 6h18 M3 12h18 M3 18h18')}</button><a href="/">${esc(space.profile.product)}</a><small>${space.options.demo ? 'Laboratório sintético' : 'Perfil local'}</small><button id="theme">Tema claro</button></header>
 <main data-live="${!!live}">${content({ space, params, key, view, id })}</main><script nonce="${key}">${script}</script></body></html>`
}
