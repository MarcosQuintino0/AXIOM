import { esc, href, icon, progress } from '../design/components.js'
import { when } from '../format.js'
import type { Automation, Pipeline } from '../health.js'
import type { Workspace } from '../workspace.js'
import { displayName } from './tests-parts.js'

const unfinished = new Set(['running', 'pending'])

/** Finished jobs, only when the jobs of this run were already read. */
function jobs(space: Workspace, run: Pipeline) {
  const list = space.details.get(run)?.jobs ?? []
  if (!list.length) return { text: '', barHtml: '' }
  const done = list.filter((job) => !unfinished.has(job.status)).length
  const text = `${done} de ${list.length} jobs concluídos`
  return { text, barHtml: progress(done, list.length, text) }
}

function strip(space: Workspace, name: string, run: Pipeline) {
  const { text, barHtml } = jobs(space, run)
  const detail = [
    'Execução ' + (run.number ?? run.id),
    text,
    run.started && 'começou: ' + when(run.started),
  ]
  const address = href('run', { project: run.project, id: run.id })
  return `<a class="work-running tone-run" href="${esc(address)}">${icon('sync', 24)}<span><b>${esc(name)} está rodando</b><small>${esc(detail.filter(Boolean).join(', '))}</small></span>${barHtml}${icon('arrow')}</a>`
}

/** One strip for each pipeline that is running now. */
export function running(space: Workspace, items: Automation[]) {
  return items
    .flatMap((item) =>
      item.runs
        .filter((run) => run.status === 'running')
        .map((run) => strip(space, displayName(item, items), run)),
    )
    .join('')
}
