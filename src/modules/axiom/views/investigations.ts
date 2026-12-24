import {
  badge,
  empty,
  esc,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  table,
  twoLines,
} from '../design/components.js'
import { when } from '../format.js'
import { executor, readable } from './flow-record.js'
import type { Props } from './props.js'

const choose = () =>
  linkButton({ href: href('activities'), label: 'Escolher um chamado', kind: 'primary' })

function completed(total: number | undefined) {
  if (total === undefined) return 'Registro danificado'
  const full = total === 8 ? ' class="complete"' : ''
  return `<span class="flow-progress"><progress${full} max="8" value="${total}" aria-hidden="true"></progress>${total} de 8</span>`
}

function attempts({ space }: Props) {
  const records = space.journal.recent()
  const states = records.map((run) => space.status(run.id, run.state))
  const rows = records.map((run, position) => [
    twoLines(
      `<a href="${esc(href('flow', { id: run.id }))}">${esc(run.title)}</a>`,
      'Chamado ' + run.item,
    ),
    esc(executor(run.client)),
    completed(readable(space.journal, run.id)?.stages.length),
    esc(when(run.time)),
    badge('run', states[position] ?? run.state),
  ])
  const content = table({
    label: 'Tentativas',
    columns: [
      { label: 'Chamado' },
      { label: 'Quem executou', optional: true },
      { label: 'Etapas', optional: true },
      { label: 'Início', optional: true },
      { label: 'Situação' },
    ],
    rowsHtml: rows,
  })
  const warning = states.includes('interrupted')
    ? notice(
        'idle',
        'Uma tentativa interrompida não vira parecer. Confira a versão e execute de novo.',
        { icon: 'pause' },
      )
    : ''
  return panel('Tentativas', `<div class="flow-attempts">${content}</div>`) + warning
}

/** Investigações: every attempt, including the ones that did not finish. */
export function investigations(props: Props) {
  const none = !props.space.journal.recent().length
  return (
    pageHeader({
      title: 'Investigações',
      subtitle: 'Todas as tentativas, inclusive as que não terminaram',
      actionsHtml: none ? '' : choose(),
    }) +
    (none
      ? panel(
          'Tentativas',
          empty({
            title: 'Nenhuma tentativa registrada.',
            text: 'Escolha um chamado e execute o fluxo para acompanhar o trabalho aqui.',
            icon: 'search',
            actionHtml: choose(),
          }),
        )
      : attempts(props))
  )
}
