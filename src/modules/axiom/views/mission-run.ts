/** An open investigation: what happens now, who does it, and the place to guide the agents. */
import { lucide, v2Form, v2Link } from '../design/components.js'
import { band, disclosure, part, phases } from '../design/v2-detail.js'
import { placedHref } from '../list-place.js'
import type { AttemptView } from '../missions/model.js'
import { agentsBlock } from './mission-agents.js'
import { casesBlock } from './mission-cases.js'
import { frame, notices } from './mission-frame.js'
import { impactBlock } from './mission-impact.js'
import { understoodBlock } from './mission-plan.js'
import { canRaise, duration, isActive, type MissionProps } from './mission-shared.js'
import { nowText, progressOf, stageCount, stageLinks } from './mission-stages.js'
import { guidanceList, historyBlock } from './mission-step.js'
import { sourcesBlock } from './proof-impact.js'

const reviewNames = {
  none: 'Sem revisor',
  pending: 'Revisão pendente',
  confirmed: 'Confirmada pelo revisor',
  diverged: 'O revisor discordou',
} as const

/** How the independent review stands, in words. */
export const reviewText = ({ review }: { review: keyof typeof reviewNames }) => reviewNames[review]

function control({ key }: MissionProps, attempt: AttemptView) {
  const { id, status, wish } = attempt
  if (wish) return ''
  const base = { csrf: key, id, kind: 'outline' as const }
  return status === 'paused'
    ? v2Form({ ...base, op: 'mission-resume', label: 'Retomar', icon: 'play' })
    : v2Form({ ...base, op: 'mission-pause', label: 'Pausar', icon: 'pause' })
}

function progress(props: MissionProps, attempt: AttemptView) {
  const { position, value } = progressOf(attempt)
  const working = isActive(attempt) && attempt.status !== 'queued'
  return band({
    position: `Etapa ${position + 1} de ${stageCount} · ${duration(attempt.usedMs)}`,
    text: nowText(attempt),
    working,
    icon: working ? 'loader-circle' : attempt.status === 'queued' ? 'clock' : 'circle-pause',
    done: value,
    total: stageCount,
    actionsHtml: control(props, attempt),
  })
}

/** Outside of every region that refreshes, so what is being typed is never lost. */
function guide({ key }: MissionProps, attempt: AttemptView) {
  const bodyHtml = `<label for="note">${lucide('message-square-text', 17)}Orientar o agente</label><textarea id="note" name="text" rows="3" required maxlength="2000" placeholder="Faltou verificar…"></textarea>`
  const form = v2Form({
    csrf: key,
    op: 'mission-guide',
    id: attempt.id,
    label: 'Enviar orientação',
    icon: 'send',
    kind: 'outline',
    bodyHtml,
  })
  return `<section class="v2-block v2-guide" id="guide">${form}${part('guidance', guidanceList(attempt))}</section>`
}

function foot({ key, desk, params }: MissionProps, attempt: AttemptView) {
  const cancel =
    attempt.wish === 'cancel'
      ? ''
      : disclosure(
          { id: 'cancel', label: 'Cancelar investigação', kind: 'more' },
          `<p>O trabalho será interrompido. O histórico ficará disponível.</p>${v2Form({
            csrf: key,
            op: 'mission-cancel',
            id: attempt.id,
            label: 'Confirmar cancelamento',
            icon: 'circle-stop',
          })}`,
        )
  const raise = canRaise(desk, attempt)
    ? v2Link({
        href: placedHref(params, 'mission-raise', { id: attempt.id }),
        label: 'Adicionar um revisor',
        kind: 'link',
      })
    : ''
  return `<div class="v2-foot"><p>Você pode sair desta página. O resultado fica em Investigações.</p>${part('foot', raise + cancel)}</div>`
}

/** The page of an investigation that can still change. Each region refreshes on its own. */
export function runPage(props: MissionProps, attempt: AttemptView) {
  const side = `<div class="v2-side">${part('phases', phases(stageLinks(attempt)))}${guide(props, attempt)}${foot(props, attempt)}</div>`
  const stream = [
    part('plan', casesBlock(props, attempt)),
    part('agents', agentsBlock(attempt)),
    part('impact', impactBlock(props, attempt) + sourcesBlock(props, attempt)),
    part('understood', understoodBlock(props, attempt)),
    part('history', historyBlock(props, attempt)),
  ]
  return `<div class="v2-wide">${frame(attempt, attempt.title, '', props)}${part('notices', notices(attempt, props.params))}${part('now', progress(props, attempt))}<div class="v2-cols">${side}<div class="v2-stream">${stream.join('')}</div></div></div>`
}
