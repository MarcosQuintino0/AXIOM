/** Jobs of one run: live progress and steps. */
import { badge, entry, esc, notice, panel, progress, textLink } from '../design/components.js'
import { plural } from '../format.js'
import type { Job } from '../github.js'
import { missing, pageHref, type RunPage } from './run-state.js'
import { doneJobs, elapsed } from './tests-parts.js'

/** How long a job took, or why that is not known. */
export function jobTime(job: Job) {
  if (!job.started) return 'Aguardando para começar'
  if (job.status === 'running') return `Rodando há ${elapsed(job.started, Date.now())}`
  const took = job.ended ? elapsed(job.started, job.ended) : ''
  return took ? `Levou ${took}` : 'Sem duração registrada'
}

/** The steps of one job, in the order in which they ran. */
export const jobSteps = (job: Job) =>
  job.steps.length
    ? `<ul class="job-steps" aria-label="Etapas do job ${esc(job.name)}">${job.steps
        .map((step) => `<li><span>${esc(step.name)}</span>${badge('pipeline', step.status)}</li>`)
        .join('')}</ul>`
    : ''

const logLink = (page: RunPage, job: Job) =>
  textLink({ href: pageHref(page, { job: String(job.id) }), label: `Ver log de ${job.name}` })

function jobRow(page: RunPage, job: Job) {
  const count = plural(job.steps.length, 'etapa', 'etapas')
  const row = entry({
    title: job.name,
    detail: `${jobTime(job)}, ${count}`,
    asideHtml: badge('pipeline', job.status) + logLink(page, job),
  })
  return row + jobSteps(job)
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
    progress(done, jobs.length, title) + jobs.map((job) => jobRow(page, job)).join(''),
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
