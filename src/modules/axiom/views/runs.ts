import { automationKind } from '../automation.js'
import {
  badge,
  code,
  empty,
  esc,
  type Filter,
  filters,
  href,
  linkButton,
  pageHeader,
  panel,
  table,
  textLink,
  twoLines,
} from '../design/components.js'
import { isOpen } from '../details.js'
import { when } from '../format.js'
import {
  type Automation,
  automations,
  type Pipeline,
  recentRuns,
  runDate,
  runNumber,
} from '../health.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { breakage } from './tests-breakage.js'
import {
  dayLabel,
  displayName,
  duration,
  fixed,
  runHref,
  sheet,
  testSummary,
} from './tests-parts.js'

const every = { id: '', label: 'Todas', has: (_run: Pipeline) => true }
const states = [
  every,
  { id: 'running', label: 'Rodando', has: isOpen },
  { id: 'failed', label: 'Falharam', has: (run: Pipeline) => run.status === 'failed' },
  { id: 'passed', label: 'Passaram', has: (run: Pipeline) => run.status === 'success' },
]

const address = (project: string, status: string) =>
  href('runs', { ...(project && { project }), ...(status && { status }) })

function statusFilters(runs: Pipeline[], project: string, status: string) {
  const items = states.map((state): Filter => ({
    label: state.label,
    count: runs.filter(state.has).length,
    href: address(project, state.id),
    current: state.id === status,
  }))
  return filters('Situação', items)
}

/** Only useful when there is more than one automation to choose from. */
function automationFilters(all: Automation[], project: string, status: string) {
  if (all.length < 2) return ''
  const item = (value: string, label: string): Filter => ({
    label,
    href: address(value, status),
    current: value === project,
  })
  const each = all.map((entry) => item(entry.project, displayName(entry, all)))
  return filters('Automação', [item('', 'Todas as automações'), ...each])
}

const columns = [
  { label: 'Automação' },
  { label: 'Horário' },
  { label: 'Resultado' },
  { label: 'Testes', optional: true },
  { label: 'Branch', optional: true },
  { label: 'Commit', optional: true },
  { label: 'Duração', optional: true },
]

function cells(space: Workspace, run: Pipeline, all: Automation[]) {
  const item = all.find((entry) => entry.project === run.project)
  const name = item ? displayName(item, all) : automationKind(run.project).label
  const link = `<a href="${esc(runHref(run))}">${esc(name)}</a>`
  return [
    twoLines(link, `Execução ${runNumber(run)}`),
    fixed(when(runDate(run)).split(', ').at(-1) ?? ''),
    badge('pipeline', run.status),
    fixed(testSummary(space, run)),
    esc(run.ref),
    code(run.sha.slice(0, 8)),
    fixed(duration(run)),
  ]
}

/** Running first, then one section for each day, from the newest. */
function sections(runs: Pipeline[]) {
  const sorted = runs.toSorted(
    (a, b) => Date.parse(runDate(b)) - Date.parse(runDate(a)) || b.id - a.id,
  )
  const groups = new Map<string, Pipeline[]>()
  const running = sorted.filter(isOpen)
  if (running.length) groups.set('Rodando agora', running)
  for (const run of sorted.filter((item) => !isOpen(item))) {
    const day = dayLabel(runDate(run))
    groups.set(day, [...(groups.get(day) ?? []), run])
  }
  return [...groups]
}

const nothing = (title: string, text: string, to: string, label: string) =>
  sheet(empty({ title, text, actionHtml: linkButton({ href: to, label }) }))

function record(props: Props, read: Pipeline[], shown: Pipeline[], all: Automation[]) {
  if (!read.length)
    return nothing(
      'Nenhuma execução lida.',
      'Confira as fontes em Conexões e sincronize.',
      href('connections'),
      'Ver conexões',
    )
  if (!shown.length)
    return nothing(
      'Nenhuma execução neste filtro.',
      'Há execuções em outra situação.',
      address(props.params.get('project') ?? '', ''),
      'Ver todas as situações',
    )
  const list = sections(shown).map(([title, runs]) => {
    const rowsHtml = runs.map((run) => cells(props.space, run, all))
    return panel(title, table({ label: title, columns, rowsHtml }))
  })
  return (
    list.join('') +
    '<p class="footnote">O commit é do repositório de testes. A versão do produto é informada em cada chamado.</p>'
  )
}

/** Execuções. */
export function runs(props: Props) {
  const { space, params } = props
  const project = params.get('project') ?? ''
  const state = states.find((item) => item.id === params.get('status')) ?? every
  const all = automations(space)
  const matches = (name: string) => !project || project === name
  const read = recentRuns(space.snapshot.pipelines.filter((run) => matches(run.project)))
  const back = project ? textLink({ href: address('', state.id), label: 'Ver todas' }) : ''
  return (
    pageHeader({
      title: 'Execuções',
      subtitle: project
        ? `Execuções de ${project}, da mais recente à mais antiga`
        : 'O que está rodando e o que já rodou, em todas as automações',
      actionsHtml: back + syncForm(props),
    }) +
    statusFilters(read, project, state.id) +
    automationFilters(all, project, state.id) +
    breakage(
      all.filter((item) => matches(item.project)),
      all,
    ) +
    record(props, read, read.filter(state.has), all)
  )
}
