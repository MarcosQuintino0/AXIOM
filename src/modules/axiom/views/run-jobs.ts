/** Jobs of one run: live progress, the list with its log links and the chosen log. */
import { badge, entry, esc, log, notice, panel, progress, textLink } from '../design/components.js'
import { plural } from '../format.js'
import type { Job } from '../github.js'
import { missing, pageHref, type RunPage } from './run-state.js'
import { doneJobs, elapsed } from './tests-parts.js'

function jobTime(job: Job) {
  if (!job.started) return 'Aguardando para começar'
  if (job.status === 'running') return `Rodando há ${elapsed(job.started, Date.now())}`
  const took = job.ended ? elapsed(job.started, job.ended) : ''
  return took ? `Levou ${took}` : 'Sem duração registrada'
}

const steps = (job: Job) =>
  job.steps.length
    ? `<ul class="job-steps" aria-label="Etapas do job ${esc(job.name)}">${job.steps
        .map((step) => `<li><span>${esc(step.name)}</span>${badge('pipeline', step.status)}</li>`)
        .join('')}</ul>`
    : ''

const logLink = (page: RunPage, job: Job) =>
  textLink({ href: pageHref(page, { job: String(job.id) }), label: `Ver log de ${job.name}` })

function jobRow(page: RunPage, job: Job, withSteps: boolean) {
  const count = plural(job.steps.length, 'etapa', 'etapas')
  const row = entry({
    title: job.name,
    detail: `${jobTime(job)}, ${count}`,
    asideHtml: badge('pipeline', job.status) + logLink(page, job),
  })
  return withSteps ? row + steps(job) : row
}

/** Every job with the way to its log. */
export function jobList(page: RunPage) {
  const jobs = page.detail?.jobs ?? []
  const body = jobs.length
    ? jobs.map((job) => jobRow(page, job, false)).join('')
    : missing(page, 'jobs')
  return panel('Jobs', body)
}

/** The last lines of the job chosen in the address. */
export function jobLog(page: RunPage) {
  const wanted = page.params.get('job')
  const job = page.detail?.jobs.find((item) => String(item.id) === wanted)
  if (!job) return ''
  const text = page.space.details.log(job.id)
  const body = text
    ? `<p>Só as últimas linhas. O log completo fica no serviço.</p>${log(`Log do job ${job.name}`, text)}`
    : notice(
        'warn',
        job.ended ? 'O log deste job não está disponível.' : 'O log aparece quando o job termina.',
      )
  return panel(`Log: ${job.name}`, body)
}

function liveProgress(page: RunPage) {
  const jobs = page.detail?.jobs ?? []
  if (!jobs.length) {
    const waiting = page.detail && !page.detail.gap
    return panel(
      'Andamento',
      waiting ? notice('run', 'Nenhum job começou ainda.') : missing(page, 'jobs'),
    )
  }
  const done = doneJobs(jobs)
  const title = `${done} de ${jobs.length} jobs concluídos`
  return panel(
    title,
    progress(done, jobs.length, title) + jobs.map((job) => jobRow(page, job, true)).join(''),
  )
}

/** A run that has not ended: progress, jobs and steps. */
export function running(page: RunPage) {
  return (
    liveProgress(page) +
    notice(
      'run',
      'A lista de testes aparece quando o job termina, porque só então o relatório é publicado. Esta página se atualiza sozinha.',
    ) +
    notice('idle', 'A AXIOM só acompanha. Ela não inicia, repete nem cancela execuções.')
  )
}
