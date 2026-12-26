import {
  badge,
  empty,
  entry,
  esc,
  filters,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  row,
  searchBox,
  simulated,
} from '../design/components.js'
import type { RecordView } from '../journal.js'
import { readable, sentence, verdictOf } from './flow-record.js'
import type { Props } from './props.js'
import { clock, dayName } from './reports-days.js'
import { coverage, waitingPanel } from './work-overview.js'

type Show = 'done' | 'open' | 'all'

interface Item {
  id: string
  item: string
  title: string
  time: string
  state: string
  /** Missing when the record is damaged and cannot be read. */
  run: RecordView | undefined
}

/** Every attempt, newest first. A damaged one stays listed and does not hide the others. */
function attempts({ space }: Props): Item[] {
  return space.journal.recent().map(({ id, item, title, time, state }) => ({
    id,
    item,
    title,
    time,
    state: space.status(id, state),
    run: readable(space.journal, id),
  }))
}

const situations = new Map([
  ['running', 'Em andamento.'],
  ['paused', 'Em pausa.'],
  ['waiting', 'O plano aguarda sua aprovação.'],
  ['interrupted', 'Parou antes do fim e não gerou parecer.'],
  ['cancelled', 'Cancelado antes do fim.'],
  ['error', 'Terminou com erro e não gerou parecer.'],
])

function summary({ run, state }: Item) {
  if (!run) return 'O registro está danificado e não pode ser lido.'
  const verdict = verdictOf(state)
  return verdict ? sentence(run, verdict) : (situations.get(state) ?? 'Sem parecer.')
}

function stages(run: RecordView | undefined) {
  if (!run) return '<b>Registro danificado</b>'
  const total = run.stages.length
  const full = total === 8 ? ' class="complete"' : ''
  return `<span class="flow-progress"><progress${full} max="8" value="${total}" aria-hidden="true"></progress>${total} de 8</span>`
}

function line(found: Item) {
  // A record that cannot be read proves nothing, whatever result it claims.
  const state = found.run ? badge('run', found.state) : badge('source', 'none')
  const mark = found.item.startsWith('SIM-') ? simulated() : ''
  return entry({
    href: href('flow', { id: found.id }),
    title: found.title,
    detail: `Chamado ${found.item}. ${summary(found)}`,
    leadHtml: `<span class="flow-state">${state}</span>`,
    asideHtml: `<span class="flow-aside">${mark}${stages(found.run)}<small>${esc(clock(found.time))}</small></span>`,
    className: 'ticket flow-row',
  })
}

function days(items: Item[]) {
  const groups = new Map<string, Item[]>()
  for (const found of items) {
    const day = dayName(found.time)
    groups.set(day, [...(groups.get(day) ?? []), found])
  }
  return [...groups]
    .map(
      ([day, list]) =>
        `<div class="flow-day">${panel(day, `<div>${list.map(line).join('')}</div>`)}</div>`,
    )
    .join('')
}

const choices: readonly (readonly [Show, string])[] = [
  ['done', 'Concluídos'],
  ['open', 'Não terminados'],
  ['all', 'Todos'],
]

const matches = (show: Show) => (found: Item) =>
  show === 'all' || (show === 'done') === !!verdictOf(found.state)

/** The recorded results, between what asks for a decision and what the reading covers. */
const around = ({ space }: Props, bodyHtml: string) =>
  waitingPanel(space) + bodyHtml + coverage(space)

function toolbar(items: Item[], current: Show) {
  const options = choices.map(([show, label]) => ({
    label,
    count: items.filter(matches(show)).length,
    href: href('reports', { show }),
    current: show === current,
  }))
  return row(
    searchBox('Buscar parecer', 'Chamado ou título'),
    filters('Mostrar pareceres', options),
  )
}

function results(shown: Item[]) {
  if (!shown.length) return panel('Pareceres', '<p>Nenhum parecer neste filtro.</p>')
  const stopped = shown.some((found) => found.state === 'interrupted')
  const warning = stopped
    ? notice(
        'idle',
        'Uma tentativa interrompida não vira parecer. Confira a versão e execute de novo.',
        { icon: 'pause' },
      )
    : ''
  return (
    '<p id="missing" hidden>Nenhum resultado para esta busca.</p>' +
    days(shown) +
    warning +
    '<p>Um parecer aprovado cobre só as verificações executadas, na versão informada.</p>'
  )
}

const nothing = () =>
  panel(
    'Pareceres',
    empty({
      title: 'Nenhum parecer ainda.',
      text: 'Escolha um chamado e execute o fluxo para acompanhar o trabalho aqui.',
      icon: 'doc',
      actionHtml: linkButton({
        href: href('activities'),
        label: 'Escolher um chamado',
        kind: 'primary',
      }),
    }),
  )

/** Investigações of a product: what waits, then every attempt of every ticket, from the finished ones to the stopped ones. */
export function reports(props: Props) {
  const items = attempts(props)
  const wanted = props.params.get('show')
  const show: Show = wanted === 'done' || wanted === 'open' ? wanted : 'all'
  const header = pageHeader({
    title: 'Investigações',
    subtitle: 'Cada teste de chamado, do que terminou ao que parou no meio',
  })
  if (!items.length) return header + around(props, nothing())
  const list = toolbar(items, show) + results(items.filter(matches(show)))
  return header + around(props, list)
}
