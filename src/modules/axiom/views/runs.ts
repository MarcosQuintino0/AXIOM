import { automationKind } from '../automation.js'
import {
  badge,
  code,
  empty,
  esc,
  href,
  linkButton,
  pageHeader,
  table,
  textLink,
} from '../design/components.js'
import { when } from '../format.js'
import { type Automation, automations, type Pipeline } from '../health.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { breakage } from './tests-breakage.js'
import { displayName, fixed, sheet } from './tests-parts.js'

const columns = [
  { label: 'Automação' },
  { label: 'Execução', optional: true },
  { label: 'Branch', optional: true },
  { label: 'Commit', optional: true },
  { label: 'Horário' },
  { label: 'Resultado' },
]

function cells(run: Pipeline, all: Automation[]) {
  const item = all.find((entry) => entry.project === run.project)
  return [
    esc(item ? displayName(item, all) : automationKind(run.project).label),
    String(run.id),
    esc(run.ref),
    code(run.sha.slice(0, 8)),
    fixed(when(run.updated)),
    badge('pipeline', run.status),
  ]
}

const nothing = () =>
  sheet(
    empty({
      title: 'Nenhuma execução lida.',
      text: 'Confira as fontes em Integrações e sincronize.',
      actionHtml: linkButton({ href: href('connections'), label: 'Ver integrações' }),
    }),
  )

function record(runs: Pipeline[], all: Automation[]) {
  if (!runs.length) return nothing()
  const newestFirst = runs.toSorted((a, b) => b.updated.localeCompare(a.updated) || b.id - a.id)
  const rowsHtml = newestFirst.map((run) => cells(run, all))
  return (
    sheet(table({ label: 'Execuções', columns, rowsHtml })) +
    '<p class="footnote">O commit é do repositório de testes. A versão do produto é informada em cada chamado.</p>'
  )
}

/** Execuções. */
export function runs(props: Props) {
  const { space, params } = props
  const filter = params.get('project')
  const all = automations(space)
  const matches = (project: string) => !filter || project === filter
  const back = filter ? textLink({ href: href('runs'), label: 'Ver todas' }) : ''
  return (
    pageHeader({
      title: 'Execuções',
      subtitle: filter
        ? `Pipelines do GitLab de ${filter}, da mais recente à mais antiga`
        : 'Pipelines do GitLab, da mais recente à mais antiga',
      actionsHtml: back + syncForm(props),
    }) +
    breakage(
      all.filter((item) => matches(item.project)),
      all,
    ) +
    record(
      space.snapshot.pipelines.filter((run) => matches(run.project)),
      all,
    )
  )
}
