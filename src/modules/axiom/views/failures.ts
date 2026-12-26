/** Failures of the synthetic automation and the way into their investigations. */
import {
  esc,
  href,
  lucide,
  mark,
  sectionTitle,
  sheet,
  v2Form,
  v2Link,
} from '../design/components.js'
import { observedText } from '../failure-lab/draft.js'
import type { FailureView } from '../failure-lab/model.js'
import type { Pipeline } from '../health.js'
import type { TestResult } from '../junit.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { runHref } from './tests-parts.js'

const inProgress = new Set(['queued', 'running'])

/** One click starts the investigation. A second one opens what already exists. */
function investigation({ space, key }: Props, failure: FailureView, compact: boolean) {
  const { investigation: found, spec } = failure
  if (found && (inProgress.has(found.status) || found.status === 'done'))
    return v2Link({
      href: href('failure', { id: found.id }),
      label: inProgress.has(found.status) ? 'Acompanhar' : 'Ver investigação',
      icon: 'scan-search',
      kind: 'soft',
      name: `Abrir investigação de ${spec.title}`,
      compact,
    })
  if (!space.options.failures?.ready) return ''
  return v2Form({
    csrf: key,
    op: 'failure-investigate',
    id: failure.id,
    label: found ? 'Investigar de novo' : 'Investigar falha',
    name: `Investigar falha de ${spec.title}`,
    icon: 'scan-search',
    kind: 'primary',
    compact,
  })
}

const needsClaude =
  'A investigação da falha usa o Claude real. Abra o painel com AXIOM_AGENTS=1 para liberar.'

/** The failure of the laboratory behind one test of a run. */
const failureOf = ({ options }: Workspace, run: Pipeline, test: TestResult) =>
  options.failures?.failureOf(run.id, test.name)

/** Action of the page of a run. Without the engine it says so, and offers nothing false. */
export function investigateTest(props: Props, run: Pipeline, test: TestResult) {
  const { failures } = props.space.options
  if (!failures)
    return '<p class="v2-fine">A investigação automática de uma falha só existe no Mercado Demo por enquanto.</p>'
  const failure = failureOf(props.space, run, test)
  if (!failure) return ''
  const action = investigation(props, failure, false)
  const cost = failures.ready
    ? 'O teste fictício e o que ele mostrou vão ao Claude e gastam a sua cota.'
    : needsClaude
  return `<div class="v2-actions">${action}<span class="v2-fine">${cost}</span></div>`
}

function row(props: Props, failure: FailureView) {
  const { run, spec, pipeline, job } = failure
  const at = { project: failure.project, id: pipeline }
  const address = runHref(at, { test: spec.title, job: String(job) })
  return `<div class="v2-entry v2-failure"><span class="tone-fail v2-failure-mark">${lucide('circle-x', 19)}</span><span class="v2-entry-text"><strong><a href="${esc(address)}">${esc(spec.title)}</a></strong><small>Esperado: ${esc(run.expected || 'não informado')} · Obtido: ${esc(observedText(run))}</small></span>${investigation(props, failure, true)}</div>`
}

/** Runs the synthetic suite in a real browser. Only the laboratory has this button. */
export function runSuiteAction({ space, key }: Props) {
  const { failures } = space.options
  if (!failures) return ''
  if (failures.pipelines().some((run) => run.status === 'running'))
    return mark('run', 'loader-circle', 'Testes rodando')
  return v2Form({
    csrf: key,
    op: 'failure-run',
    id: '',
    label: 'Rodar testes',
    icon: 'play',
    compact: true,
  })
}

/** What failed in the newest run of the laboratory, on the main page. */
export function failuresSection(props: Props) {
  const { failures } = props.space.options
  const found = failures?.failures() ?? []
  if (!failures || !found.length) return ''
  const note = failures.ready ? '' : `<p class="v2-fine v2-more-tickets">${needsClaude}</p>`
  return `<section class="v2-section" aria-label="Falhas da última execução">${sectionTitle('Falhas da última execução', found.length)}${sheet(found.map((failure) => row(props, failure)))}${note}</section>`
}
