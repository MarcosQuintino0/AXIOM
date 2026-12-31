/** Execução: what happened in one run, live or finished. */
import { dayKey } from '../calendar.js'
import {
  backLink,
  blank,
  blockTitle,
  code,
  crumbLink,
  esc,
  href,
  log,
  lucide,
  type LucideName,
  notice,
  pageTitle,
  sideBySide,
  split,
  statusMark,
  statusOf,
  surface,
  type Tone,
  trail,
  v2Link,
} from '../design/components.js'
import { isOpen } from '../details.js'
import { plural, when } from '../format.js'
import type { Job } from '../github.js'
import { automations, type Pipeline, runDate, runNumber } from '../health.js'
import type { TestResult } from '../junit.js'
import type { Workspace } from '../workspace.js'
import { investigateTest } from './failures.js'
import type { Props } from './props.js'
import { clues, testHistory } from './run-aside.js'
import { jobSteps, jobTime, running } from './run-jobs.js'
import { reportNotes, testList } from './run-report.js'
import {
  chosenJob,
  chosenTest,
  missing,
  pageHref,
  type RunPage,
  selectedRun,
  testChoice,
} from './run-state.js'
import { displayName, duration, external } from './tests-parts.js'

const unknown = () =>
  `<div class="v2-wide">${trail(backLink(href('home'), 'Painel'))}${pageTitle({ title: 'Execução não encontrada' })}${blank(
    {
      icon: 'file-question',
      title: 'Não foi possível identificar uma única execução entre as que foram lidas.',
      text: 'A AXIOM lê só as execuções mais recentes. Volte ao Painel ou atualize a leitura.',
      actionHtml: v2Link({ href: href('runs'), label: 'Ver execuções' }),
    },
  )}</div>`

/** The laboratory identifies its suite and screen. That is not a commit of a repository. */
const contentName = ({ options }: Workspace) => (options.failures ? 'Suíte e tela' : 'Commit')

function header({ space }: Props, run: Pipeline) {
  const all = automations(space)
  const item = all.find((entry) => entry.project === run.project)
  const name = item ? displayName(item, all) : run.project
  const took = duration(run)
  const time = took ? `, ${isOpen(run) ? 'rodando há' : 'durou'} ${took}` : ''
  const day = dayKey(runDate(run))
  const links = trail(
    backLink(href('home'), 'Painel'),
    crumbLink(href('suite', { project: run.project }), name, 'layers'),
    crumbLink(href('history', { project: run.project, day }), 'Execuções do dia', 'calendar-days'),
  )
  const title = pageTitle({
    title: `${name}, execução ${runNumber(run)}`,
    subtitle: `${when(runDate(run))}${time}${run.title ? ` · ${run.title}` : ''}`,
    actionsHtml: `<div class="v2-row">${statusMark(statusOf('pipeline', run.status))}${external(run)}</div>`,
  })
  const access = v2Link({
    href: href('permissions', { name: run.project }),
    label: 'Permissões do repositório',
    icon: 'lock-keyhole',
    kind: 'link',
  })
  const branch = `<div class="v2-branch"><span>${lucide('git-branch', 16)}Branch ${code(run.ref)}</span><span>${lucide('git-commit-horizontal', 16)}${contentName(space)} ${code(run.sha.slice(0, 8))}</span>${space.options.failures ? '' : access}</div>`
  return links + title + branch
}

const jobIcon: Partial<Record<Tone, LucideName>> = {
  pass: 'circle-check',
  fail: 'circle-x',
  run: 'loader-circle',
}

function jobRow(page: RunPage, job: Job, chosen: Job | undefined) {
  const { tone, label } = statusOf('pipeline', job.status)
  const icon = jobIcon[tone] ?? 'minus'
  const current = job === chosen ? ' aria-current="true"' : ''
  return `<a class="v2-job tone-${tone}" href="${esc(pageHref(page, { job: String(job.id) }))}#job"${current}>${lucide(icon)}<span>${esc(job.name)}<span class="sr">, ${esc(label)}</span></span>${lucide('chevron-right', 15)}</a>`
}

function jobs(page: RunPage, chosen: Job | undefined) {
  const list = page.detail?.jobs ?? []
  const body = list.length
    ? list.map((job) => jobRow(page, job, chosen)).join('')
    : missing(page, 'jobs')
  return surface(blockTitle('workflow', 'Jobs') + body, 'v2-jobs')
}

function jobLog(page: RunPage, job: Job) {
  const text = page.space.details.log(job.id)
  const body = text
    ? `<p class="v2-fine">Só as últimas linhas. O log completo fica no serviço.</p>${log(`Log do job ${job.name}`, text)}`
    : notice(
        'warn',
        job.ended ? 'O log deste job não está disponível.' : 'O log aparece quando o job termina.',
      )
  const open = page.params.has('job') ? ' open' : ''
  return `<details class="v2-job-log" id="log"${open}><summary>Ver registro do job</summary>${body}</details>`
}

/** What the test expected and got. The message and the detail are the ones of the report. */
function failure(props: Props, page: RunPage, test: TestResult) {
  const { expected, received, message, detail } = test
  const values = expected || received ? sideBySide(expected, received, expected !== received) : ''
  const said = message && message !== received ? `<p>${esc(message)}</p>` : ''
  const more = detail
    ? `<details id="detalhe"><summary>Ver detalhe da falha</summary>${log('Detalhe da falha', detail)}</details>`
    : ''
  const none = values || said || more ? '' : '<p>O relatório não traz a mensagem da falha.</p>'
  return values + said + none + investigateTest(props, page.run, test) + more
}

function evidence(props: Props, page: RunPage, test: TestResult) {
  const outcome =
    test.status === 'passed'
      ? notice('pass', 'Este teste passou nesta execução.')
      : notice('idle', 'Este teste foi ignorado nesta execução.')
  const body = test.status === 'failed' ? failure(props, page, test) : outcome
  return `<div class="v2-evidence"><small>${esc(test.file)}</small><h3>${esc(test.name)}</h3>${body}</div>`
}

const failedTests = (page: RunPage) =>
  page.detail?.tests?.filter((test) => test.status === 'failed') ?? []

function otherFailures(page: RunPage, open: TestResult | undefined) {
  const others = failedTests(page).filter((test) => test !== open)
  if (!others.length) return ''
  const rows = others
    .map(
      (test) =>
        `<a class="v2-entry" href="${esc(pageHref(page, testChoice(page.run, test)))}#job">${lucide('circle-x', 17)}<span class="v2-entry-text"><strong>${esc(test.name)}</strong><small>${esc(test.file)}</small></span>${lucide('chevron-right', 16)}</a>`,
    )
    .join('')
  return `<div class="v2-other-tests"><h3>Outros testes com falha</h3>${rows}</div>`
}

/** Keep workflow metadata separate from the verdict and the version of the product. */
function provenance(page: RunPage, test: TestResult) {
  const { run } = page
  if (!page.space.profile.sources.github?.includes(run.project)) return ''
  const attempt = run.attempt
    ? 'Tentativa do fluxo ' + String(run.attempt)
    : 'Tentativa do fluxo desconhecida'
  const artifact = test.artifact
    ? 'Artefato JUnit ' + String(test.artifact)
    : 'Artefato desconhecido'
  return notice(
    'idle',
    [
      run.project,
      attempt,
      artifact,
      'Vínculo entre artefato e tentativa não confirmado',
      'Versão do produto não confirmada',
    ].join(' · '),
  )
}

/** The report belongs to the run. It does not tell which job ran each test. */
function origin(page: RunPage) {
  if (!page.detail?.jobs.length) return ''
  return '<p class="v2-fine">O relatório é da execução inteira. O vínculo entre teste e job é inconclusivo. Consulte o log do job separadamente.</p>'
}

/** The chosen job, with the failed test when that is what the person came to see. */
function content(props: Props, page: RunPage, job: Job | undefined, test: TestResult | undefined) {
  const picked = page.params.has('test') || !job || job.status === 'failed'
  const shown = picked ? test : undefined
  const failed = failedTests(page).length
  const aside =
    shown && failed
      ? `<span class="v2-failed-count">${plural(failed, 'teste com falha', 'testes com falha')}</span>`
      : ''
  const title = blockTitle(
    'flask-conical',
    shown ? 'Teste da execução' : (job?.name ?? 'Testes'),
    aside,
  )
  const steps = job && !shown ? `<p>${esc(jobTime(job))}</p>${jobSteps(job)}` : ''
  const body =
    (shown
      ? provenance(page, shown) +
        evidence(props, page, shown) +
        otherFailures(page, shown) +
        origin(page)
      : steps) +
    (job && (page.params.has('job') || job.status === 'failed') ? jobLog(page, job) : '')
  return `<section class="v2-surface" id="job">${title}${reportNotes(page)}${body}</section>`
}

/** Everything else that was read about the tests of this run. */
function more(page: RunPage, test: TestResult | undefined) {
  const tests = page.detail?.tests
  const main = tests?.length ? testList(page, tests, test) : ''
  const aside = (test ? testHistory(page, test) : '') + clues(page, test)
  if (!main && !aside) return ''
  const open = page.params.has('show') ? ' open' : ''
  return `<details class="v2-run-more" id="mais"${open}><summary>Todos os testes, histórico e pistas</summary><div>${main && aside ? split(main, aside) : main + aside}</div></details>`
}

function finished(props: Props, page: RunPage) {
  const test = chosenTest(page)
  const job = chosenJob(page)
  return `<div class="v2-cols">${jobs(page, job)}${content(props, page, job, test)}</div>${more(page, test)}`
}

function live(page: RunPage) {
  const job = page.params.has('job') ? chosenJob(page) : undefined
  return `<div class="stack">${running(page)}${job ? surface(blockTitle('workflow', job.name) + jobLog(page, job)) : ''}</div>`
}

/** Execução: jobs, the failed test and everything else that was read about it. */
export function run(props: Props) {
  const { space, params } = props
  const found = selectedRun(space.snapshot.pipelines, params)
  if (!found) return unknown()
  const page: RunPage = { space, params, run: found, detail: space.details.get(found) }
  const body = isOpen(found) ? live(page) : finished(props, page)
  return `<div class="v2-wide">${header(props, found)}${body}</div>`
}
