/** Pieces shared by the screens about automations, runs and repositories. */
import { empty, esc, href, icon, linkButton } from '../design/components.js'
import { isOpen } from '../details.js'
import { plural, when } from '../format.js'
import type { Job } from '../github.js'
import { type Automation, type Pipeline, runNumber } from '../health.js'
import type { TestResult } from '../junit.js'
import type { Workspace } from '../workspace.js'

/** A panel whose only content is a table that already has its own accessible name. */
export const sheet = (bodyHtml: string) =>
  `<section class="panel tests-sheet">${bodyHtml}</section>`

/** The test type, or the repository name when two repositories share the same type. */
export function displayName(item: Automation, all: Automation[]) {
  const repeated = all.filter((other) => other.kind.label === item.kind.label).length > 1
  return repeated ? item.project : item.kind.label
}

/** Icon of the test type beside trusted markup that names it. */
export function withKind(item: Automation, contentHtml: string) {
  return `<span class="kind">${icon(item.kind.icon)}${contentHtml}</span>`
}

/** Text that must stay on one line, such as a date in a table. */
export const fixed = (text: string) => `<span class="fixed">${esc(text)}</span>`

/** Shown when the profile has no project to read. */
export const noProjects = () =>
  sheet(
    empty({
      title: 'Nenhuma automação configurada.',
      text: 'Inclua os projetos do GitLab no perfil local e reinicie a AXIOM.',
      actionHtml: linkButton({ href: href('connections'), label: 'Ver conexões' }),
    }),
  )

/** Address of one run, keeping what was chosen on its page. */
export const runHref = (
  run: Pick<Pipeline, 'project' | 'id'>,
  chosen: Record<string, string> = {},
) => href('run', { project: run.project, id: run.id, ...chosen })

/** Link to the run page, named by its number. */
export const runLink = (run: Pipeline, label = `Execução ${runNumber(run)}`) =>
  `<a href="${esc(runHref(run))}">${esc(label)}</a>`

function span(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000)
  const two = (value: number) => String(value).padStart(2, '0')
  if (seconds < 60) return `${seconds} s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${two(seconds % 60)} s`
  return `${Math.floor(seconds / 3600)} h ${two(Math.floor(seconds / 60) % 60)} min`
}

/** Time between two recorded moments; empty when one of them is unknown. */
export function elapsed(from: string, to: string | number) {
  const end = typeof to === 'number' ? to : Date.parse(to)
  const length = end - Date.parse(from)
  return length >= 0 ? span(length) : ''
}

/** How long a run took, or has been running. GitLab does not tell when it started. */
export function duration(run: Pipeline, now = Date.now()) {
  if (!run.started) return ''
  return elapsed(run.started, isOpen(run) ? now : run.updated)
}

/** Only GitHub projects and the example have jobs and tests to read. */
export const readsDetails = (space: Workspace, project: string) =>
  space.options.demo || !!space.profile.sources.github?.includes(project)

/** "10 passaram, 1 falhou". */
export function counts(tests: TestResult[]) {
  const total = (status: TestResult['status']) => tests.filter((t) => t.status === status).length
  const words = [
    [total('passed'), 'passou', 'passaram'],
    [total('failed'), 'falhou', 'falharam'],
    [total('skipped'), 'ignorado', 'ignorados'],
  ] as const
  const parts = words
    .filter(([count]) => count)
    .map(([count, one, many]) => plural(count, one, many))
  return parts.length ? parts.join(', ') : 'Relatório sem testes'
}

/** How many jobs ended, out of those that were read. */
export const doneJobs = (jobs: Job[]) =>
  jobs.filter((job) => !['running', 'pending'].includes(job.status)).length

/** The tests of a run in one line. It never reads as success without a report. */
export function testSummary(space: Workspace, run: Pipeline) {
  const detail = space.details.get(run)
  if (isOpen(run)) {
    const jobs = detail?.jobs ?? []
    return jobs.length ? `${doneJobs(jobs)} de ${jobs.length} jobs concluídos` : 'Ainda sem testes'
  }
  if (!readsDetails(space, run.project)) return 'Sem leitura dos testes'
  if (!detail) return 'Lendo os testes'
  return detail.tests ? counts(detail.tests) : 'Sem relatório de testes'
}

/** "Hoje, 23 de dezembro". The year only appears when it is not the current one. */
export function dayLabel(iso: string, now = new Date()) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Data desconhecida'
  const year = date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const }
  const long = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', ...year }).format(
    date,
  )
  const relative = when(iso, now).split(', ')[0]
  return relative === 'Hoje' || relative === 'Ontem' ? `${relative}, ${long}` : long
}

/** The page of the run on the service, in a new tab. Empty when the service gave none. */
export function external(run: Pipeline) {
  if (!run.url?.startsWith('https://')) return ''
  return `<a class="btn btn-secondary" href="${esc(run.url)}" target="_blank" rel="noreferrer">${icon('arrow')}Abrir no GitHub<span class="sr"> (abre em outra aba)</span></a>`
}
