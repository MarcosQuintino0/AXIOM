import {
  badge,
  esc,
  form,
  href,
  icon,
  linkButton,
  notice,
  pageHeader,
  panel,
  prose,
  row,
  simulated,
  split,
  stageNames,
  statusOf,
  steps,
  table,
  textLink,
} from '../design/components.js'
import { type Check, checks } from '../evidence.js'
import { when } from '../format.js'
import { executor, type RecordView } from '../journal.js'
import {
  attempt,
  automated,
  readable,
  stageDetail,
  unreadable,
  verdictOf,
  version,
} from './flow-record.js'
import { verdictScreen } from './flow-verdict.js'
import { waitingScreen } from './flow-waiting.js'
import { profileLinks } from './profile-links.js'
import type { Props } from './props.js'

const doing = [
  'Lendo o chamado',
  'Avaliando o impacto',
  'Conferindo a cobertura',
  'Planejando os cenários',
  'Executando as verificações',
  'Registrando a reprodução',
  'Revisando os registros',
  'Preparando o parecer',
]

function controls({ space, key }: Props, run: RecordView) {
  // The waiting screen asks for the decision itself; pausing a stopped plan means nothing.
  if (space.status(run.id, run.state) === 'waiting') return ''
  if (space.active?.id !== run.id) {
    const again = linkButton({
      href: href('ticket', { id: run.item }),
      label: 'Voltar ao chamado para testar de novo',
      icon: 'back',
      kind: verdictOf(run.state) ? 'secondary' : 'primary',
    })
    const download = href('download', { id: run.id })
    return linkButton({ href: download, label: 'Exportar registro', icon: 'down' }) + again
  }
  const paused = space.active.paused
  const act = { csrf: key, id: run.id }
  return (
    form({
      ...act,
      op: paused ? 'resume' : 'pause',
      label: paused ? 'Retomar' : 'Pausar',
      icon: paused ? 'play' : 'pause',
    }) + form({ ...act, op: 'cancel', label: 'Cancelar', kind: 'danger' })
  )
}

function header(props: Props, run: RecordView) {
  const number = attempt(props.space.journal.recent(), run)
  const known = version(run)
  const context = [
    number && number + 'ª tentativa',
    executor(run.client),
    known && 'versão ' + known,
    'início: ' + when(run.time),
  ]
  const back = textLink({
    href: href('ticket', { id: run.item }),
    label: 'Chamado ' + run.item,
    icon: 'back',
  })
  return (
    row(back, run.item.startsWith('SIM-') && simulated()) +
    pageHeader({
      title: run.title,
      subtitle: context.filter(Boolean).join(' · '),
      actionsHtml: controls(props, run) + profileLinks(props.space, run.item),
    })
  )
}

const stepHref = (run: RecordView) => (step: number) => href('flow', { id: run.id, step })

const stageText = (run: RecordView, position: number, title?: string) => {
  const stage = run.stages[position]
  return stage
    ? panel(title ?? stage.title, prose(stage.lines))
    : panel('Preparando verificação', '<p>Aguardando registros.</p>')
}

function value(check: Check, value: string) {
  const diverged = check.status === 'failed' && value !== check.expected
  return diverged ? `<b class="flow-diverged">${esc(value)}</b>` : esc(value)
}

function checkTable(list: Check[]) {
  const reading = automated(list) ? 'rodada' : 'leitura'
  const content = table({
    label: 'Verificações',
    columns: [
      { label: 'Verificação' },
      { label: 'Esperado', align: 'end' },
      { label: '1ª ' + reading, align: 'end' },
      { label: '2ª ' + reading, align: 'end', optional: true },
      { label: 'Resultado' },
    ],
    rowsHtml: list.map((check) => [
      esc(check.name),
      esc(check.expected),
      value(check, check.actual),
      value(check, check.repeat),
      badge('check', check.status),
    ]),
  })
  return panel('Verificações', `<div class="flow-checks">${content}</div>`)
}

/** The checks when they were recorded; otherwise the latest recorded text. */
function progressBody(run: RecordView) {
  const list = checks(run)
  if (list) return checkTable(list)
  if (run.stages.length > 4) return stageText(run, 4, 'Registro da execução')
  return stageText(run, run.stages.length - 1)
}

function previousVerdict({ space }: Props, run: RecordView) {
  const records = space.journal.recent()
  const older = records.slice(records.findIndex((record) => record.id === run.id) + 1)
  const found = older.find((record) => record.item === run.item && verdictOf(record.state))
  if (!found) return ''
  const number = attempt(records, { ...run, id: found.id })
  const label = number ? `Ver parecer da ${number}ª tentativa →` : 'Ver parecer anterior →'
  return textLink({ href: href('flow', { id: found.id }), label })
}

function done(props: Props, run: RecordView) {
  const items = run.stages.map((stage, position) => {
    const address = esc(stepHref(run)(position))
    return `<li>${icon('check')}<a href="${address}"><b>${esc(stage.title)}</b><small>${esc(stageDetail(run, position))}</small></a></li>`
  })
  const list = items.length
    ? `<ol class="flow-done">${items.join('')}</ol>`
    : '<p>Nenhuma etapa concluída.</p>'
  return panel('O que já foi feito', list + previousVerdict(props, run))
}

function running(props: Props, run: RecordView, state: string) {
  const position = Math.min(run.stages.length, stageNames.length - 1)
  const paused = state === 'paused'
  const title = paused ? 'Em pausa antes de ' + stageNames[position] : doing[position]
  const tone = statusOf('run', state).tone
  const now = `<div class="flow-now tone-${tone}">${icon(paused ? 'pause' : 'sync', 28)}<h2>${esc(title ?? '')}</h2><span>Etapa ${position + 1} de 8</span></div>`
  const bar = steps({ done: run.stages.length, running: !paused, href: stepHref(run) })
  return (
    `<section class="panel">${now}${bar}</section>` + split(progressBody(run), done(props, run))
  )
}

const endings = new Map([
  [
    'interrupted',
    [
      'Execução interrompida.',
      'Ela parou antes do fim e não gerou parecer. Confira a versão e execute de novo.',
    ],
  ],
  ['cancelled', ['Execução cancelada.', 'Ela não gerou parecer. Execute de novo quando quiser.']],
  [
    'error',
    [
      'Erro na execução.',
      'Não foi possível concluir. Confira o perfil, o acesso à CLI e as verificações do laboratório antes de tentar novamente.',
    ],
  ],
])
const unclear = ['Sem parecer.', 'A situação registrada não é um parecer. Execute de novo.']

/** An execution that did not conclude: what happened, what to do and what was recorded. */
function ended(props: Props, run: RecordView) {
  const [lead = '', text = ''] = endings.get(run.state) ?? unclear
  const list = checks(run)
  const status = statusOf('run', run.state)
  return (
    notice(status.tone, text, { lead, icon: status.icon }) +
    `<section class="panel">${row(badge('run', run.state), `<span>${run.stages.length} de 8 etapas</span>`)}${steps({ done: run.stages.length, href: stepHref(run) })}</section>` +
    (list ? split(checkTable(list), done(props, run)) : done(props, run))
  )
}

/** One completed stage, exactly as recorded. */
function selected(props: Props, run: RecordView, index: number) {
  const state = props.space.status(run.id, run.state)
  const active = ['running', 'paused', 'waiting'].includes(state)
  const link = (step: number, label: string) => textLink({ href: stepHref(run)(step), label })
  const previous = index ? link(index - 1, '← Anterior') : ''
  const next = index < run.stages.length - 1 ? link(index + 1, 'Próxima →') : ''
  const current = textLink({
    href: href('flow', { id: run.id }),
    label: active ? 'Ver etapa atual →' : verdictOf(state) ? 'Ver parecer →' : 'Ver situação →',
  })
  const warning =
    index === 7 && !verdictOf(state)
      ? notice('warn', 'Esta execução não terminou. O texto abaixo não vale como parecer.')
      : ''
  const bar = steps({
    done: run.stages.length,
    selected: index,
    running: state === 'running',
    href: stepHref(run),
  })
  return (
    `<section class="panel">${row(badge('run', state), current)}${bar}</section>` +
    warning +
    stageText(run, index) +
    row(previous, next)
  )
}

function content(props: Props, run: RecordView) {
  const state = props.space.status(run.id, run.state)
  const verdict = verdictOf(state)
  const step = props.params.get('step')
  const index = Number(step)
  if (step !== null && run.stages[index] && !(verdict && index === 7))
    return selected(props, run, index)
  if (verdict) return verdictScreen(props, run, verdict)
  if (state === 'waiting') return waitingScreen(props, run)
  return state === 'running' || state === 'paused' ? running(props, run, state) : ended(props, run)
}

/** Fluxo e parecer. */
export function flow(props: Props) {
  const { journal } = props.space
  const run = readable(journal, props.id)
  if (!run) {
    const damaged = journal.recent().some((record) => record.id === props.id)
    const back = { href: href('reports'), label: 'Registro indisponível · Voltar' }
    return (
      pageHeader({ title: 'Registro indisponível' }) +
      notice('warn', damaged ? unreadable : 'Nenhum registro com este endereço.', {
        actionHtml: textLink(back),
      })
    )
  }
  return header(props, run) + content(props, run)
}
