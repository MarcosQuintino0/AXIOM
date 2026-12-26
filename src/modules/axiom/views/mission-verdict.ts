/** The page of a finished investigation: the conclusion first, then what supports it. */
import { blank, blockTitle, esc, href, v2Link } from '../design/components.js'
import { disclosure } from '../design/v2-detail.js'
import type { AttemptView } from '../missions/model.js'
import { agentsBlock } from './mission-agents.js'
import { askedBlock } from './mission-asked.js'
import { casesBlock } from './mission-cases.js'
import { frame, notices } from './mission-frame.js'
import { impactResult } from './mission-impact.js'
import { resultBlock } from './mission-result.js'
import type { MissionProps } from './mission-shared.js'
import { guidanceList, historyBlock } from './mission-step.js'
import { limitsBlock, whereBlock } from './mission-where.js'
import { sourcesBlock } from './proof-impact.js'

function stopped(attempt: AttemptView) {
  const cancelled = attempt.status === 'cancelled'
  const text = blank({
    icon: cancelled ? 'circle-stop' : 'triangle-alert',
    title: cancelled ? 'Investigação cancelada.' : 'A execução falhou.',
    text: 'O que foi registrado continua abaixo.',
    actionHtml: v2Link({
      href: href('ticket', { id: attempt.ticket }),
      label: 'Investigar de novo',
    }),
  })
  return `<div id="result" tabindex="-1">${text}</div>`
}

interface Section {
  id: string
  label: string
  html: string
}

/** Shortcuts to what this page really has. */
function jumps(sections: Section[]) {
  const links = sections.map(({ id, label }) => `<a href="#${esc(id)}">${esc(label)}</a>`)
  return `<nav class="v2-jump" aria-label="Nesta página">${links.join('')}</nav>`
}

/** Words of the agents and records, for who has to audit the investigation. */
function audit(props: MissionProps, attempt: AttemptView) {
  const guidance = guidanceList(attempt)
  const blocks = [
    agentsBlock(attempt),
    sourcesBlock(props, attempt),
    guidance &&
      `<section class="v2-block">${blockTitle('message-square-text', 'Orientações')}${guidance}</section>`,
    historyBlock(props, attempt),
  ]
  return disclosure(
    { id: 'more', label: 'Ver agentes, análise do código e histórico', kind: 'more' },
    `<div class="v2-stream">${blocks.join('')}</div>`,
  )
}

/** The result in the page of the investigation. A stopped one keeps everything it recorded. */
export function resultPage(props: MissionProps, attempt: AttemptView) {
  const ended = attempt.status === 'ended'
  const all: Section[] = [
    {
      id: 'result',
      label: 'Resultado',
      html: ended ? resultBlock(props, attempt) : stopped(attempt),
    },
    { id: 'plan', label: 'Casos', html: casesBlock(props, attempt) },
    { id: 'where', label: 'Onde investigamos', html: whereBlock(props, attempt) },
    { id: 'understood', label: 'Pedido', html: askedBlock(props, attempt) },
    { id: 'impact', label: 'Impacto', html: impactResult(props, attempt) },
    { id: 'limits', label: 'Limites', html: limitsBlock(props, attempt) },
    { id: 'agents', label: 'Agentes e histórico', html: audit(props, attempt) },
  ]
  const sections = all.filter(({ html }) => html)
  const body = sections.map(({ html }) => html).join('')
  return `<div class="v2-result">${frame(attempt, attempt.title, '', props)}${ended ? notices(attempt, props.params) : ''}${jumps(sections)}<div class="v2-stream">${body}</div></div>`
}
