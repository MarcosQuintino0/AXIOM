import {
  badge,
  empty,
  href,
  linkButton,
  pageHeader,
  panel,
  split,
  textLink,
} from '../design/components.js'
import { type Automation, automations, severalBranches } from '../health.js'
import { coverageEntry } from './panel-calendar.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { lastFailures, runTable, whenBroke } from './suite-parts.js'
import { runBars } from './suites.js'
import { displayName, runHref, sheet } from './tests-parts.js'

const back = () =>
  `<div>${textLink({ href: href('suites'), label: 'Automações', icon: 'back' })}</div>`

const unknown = () =>
  back() +
  pageHeader({ title: 'Automação não encontrada' }) +
  sheet(
    empty({
      title: 'Este produto não tem essa automação.',
      text: 'Ela pode ter saído do perfil. Escolha outra na lista.',
      actionHtml: linkButton({ href: href('suites'), label: 'Ver automações' }),
    }),
  )

function header(props: Props, item: Automation, all: Automation[]) {
  const failure = item.failures ? item.finished[0] : undefined
  const open = failure
    ? linkButton({ href: runHref(failure), label: 'Abrir última falha', kind: 'primary' })
    : ''
  // Only a test type with its own layer has the button, so that no other opens the wrong one.
  const entry = props.space.coverage?.map && coverageEntry(props.space, item)
  const map = entry ? linkButton({ href: entry.href, label: 'Mapa de cobertura' }) : ''
  const branch = item.latest && !severalBranches(item) ? `, branch ${item.latest.ref}` : ''
  return pageHeader({
    title: displayName(item, all),
    subtitle: item.project + branch,
    actionsHtml: badge('pipeline', item.status) + open + map + syncForm(props),
  })
}

function body(props: Props, item: Automation) {
  if (!item.latest)
    return sheet(
      empty({
        title: 'Sem leitura desta automação.',
        text: 'Nenhuma execução foi lida. Isso não quer dizer que os testes passaram.',
        actionHtml: linkButton({ href: href('connections'), label: 'Ver conexões' }),
      }),
    )
  const main = lastFailures(props.space, item) + runTable(props.space, item)
  const aside = whenBroke(item)
  return (
    panel(
      'Últimas 10 execuções',
      runBars(item.runs, true),
      '<small>Mais antiga à esquerda</small>',
    ) + (aside ? split(main, aside) : main)
  )
}

/** Automação: one test repository, its last failures, its runs and when it broke. */
export function suite(props: Props) {
  const all = automations(props.space)
  const item = all.find((entry) => entry.project === props.params.get('project'))
  if (!item) return unknown()
  return back() + header(props, item, all) + body(props, item)
}
