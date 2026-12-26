/** Investigation of one failed automated test: its progress and, at the end, its result. */
import { backLink, crumbLink, href, pageTitle, trail, v2Form } from '../design/components.js'
import { band, part, phases } from '../design/v2-detail.js'
import type { InvestigationPhase, InvestigationView } from '../failure-lab/model.js'
import { listAddress, placeOf } from '../list-place.js'
import {
  agentsOf,
  checksBlock,
  correctionBlock,
  failureBlock,
  historyOf,
} from './mission-failure-blocks.js'
import { failureOpen, stageAt, stages } from './mission-failure-marks.js'
import { failureResult } from './mission-failure-result.js'
import { type MissionProps, unavailable } from './mission-shared.js'

export { failureOpen } from './mission-failure-marks.js'

const doing: Record<InvestigationPhase, string> = {
  evidence: 'Lendo a falha e os registros',
  hypothesis: 'Claude está levantando hipóteses',
  checks: 'Repetindo o teste e conferindo os registros',
  diagnosis: 'Claude está lendo os resultados',
  correction: 'Testando a mudança em uma cópia',
  conclusion: 'Registrando a conclusão',
}

function top({ params }: MissionProps, { failure }: InvestigationView) {
  const { project, pipeline, job, spec } = failure
  const links = trail(
    backLink(listAddress('automations', placeOf(params)), 'Investigações'),
    crumbLink(href('run', { project, id: pipeline, job }), `Pipeline ${pipeline}`, 'workflow'),
  )
  const subtitle = `Investigação de teste automatizado · ${project} · ${spec.file} · Claude`
  return links + pageTitle({ title: spec.title, subtitle })
}

function liveView(props: MissionProps, view: InvestigationView) {
  const position = stageAt(view)
  const queued = view.status === 'queued'
  const cancel = v2Form({
    csrf: props.key,
    op: 'failure-cancel',
    id: view.id,
    label: 'Cancelar',
    icon: 'circle-stop',
  })
  const now = band({
    position: `Etapa ${position + 1} de ${stages.length}`,
    text: queued ? 'Na fila · aguardando o laboratório' : doing[view.phase],
    working: !queued,
    icon: queued ? 'clock' : 'loader-circle',
    done: position,
    total: stages.length,
    actionsHtml: cancel,
  })
  const links = stages.map(([, label, target], index) => ({
    label,
    target: index === position && target !== 'failure' ? 'now' : target,
    state:
      index < position
        ? ('done' as const)
        : index === position
          ? ('now' as const)
          : ('next' as const),
  }))
  const fix = correctionBlock(view)
  const stream = [
    part('checks', checksBlock(view)),
    part('agents', agentsOf(view)),
    part('correction', fix && `<section class="v2-block">${fix}</section>`),
    part('failure', failureBlock(view)),
    part('history', historyOf(view)),
  ].join('')
  const foot =
    '<div class="v2-foot"><p>Você pode sair desta página. O resultado fica em Investigações.</p></div>'
  return `<div class="v2-wide">${top(props, view)}${part('now', now)}<div class="v2-cols"><div class="v2-side">${part('phases', phases(links))}${foot}</div><div class="v2-stream">${stream}</div></div></div>`
}

/** Detail of one failure investigation, open or finished. */
export function missionFailure(props: MissionProps) {
  const view = props.space.options.failures?.investigation(props.id)
  if (!view) return unavailable('Investigação indisponível', 'missions', 'Investigações')
  if (failureOpen(view)) return liveView(props, view)
  // The panel may still refresh this page for another failure. An equal region is not replaced.
  return `<div class="v2-reader">${top(props, view)}${part('result', failureResult(props, view))}</div>`
}
