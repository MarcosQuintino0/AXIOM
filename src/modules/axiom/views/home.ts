/** Painel: tickets to investigate, then the last thirty days of every automation. */
import { blank, href, notice, textLink, v2Link } from '../design/components.js'
import { automations } from '../health.js'
import type { Workspace } from '../workspace.js'
import { coverageSection } from './coverage-screens.js'
import { failuresSection, runSuiteAction } from './failures.js'
import type { MissionProps } from './mission-shared.js'
import { automationsSection } from './panel-calendar.js'
import { missionTickets, productTickets } from './panel-tickets.js'
import type { Props } from './props.js'
import { qaQueue } from './qa-queue.js'
import { running } from './work-running.js'

function gapNotice(space: Workspace) {
  if (!space.snapshot.gaps.length) return ''
  const more = textLink({
    href: href('connections'),
    label: 'Fontes indisponíveis · Ver detalhes',
  })
  return notice('warn', 'Uma ou mais fontes não responderam.', { actionHtml: more })
}

/** A product without repositories has nothing to read yet. */
function firstStep({ product }: Workspace) {
  if (!product || product.repositories.length) return ''
  return blank({
    icon: 'git-branch',
    title: 'Vincule os repositórios deste produto',
    text: 'Sem eles não há automações para acompanhar nem testes para rodar.',
    actionHtml: v2Link({ href: href('repos'), label: 'Abrir repositórios', kind: 'primary' }),
  })
}

/** Painel of a registered product, of a local profile or of the clinic. */
export function home(props: Props) {
  const { space } = props
  const queued = space.queue?.board !== undefined
  // With a queue, the other section only holds the simulated tickets of this product.
  const others = queued && !space.snapshot.tickets.length ? '' : productTickets(props)
  return (
    (queued ? '' : firstStep(space)) +
    gapNotice(space) +
    running(space, automations(space)) +
    qaQueue(props) +
    others +
    coverageSection(props) +
    automationsSection(props)
  )
}

/** Painel of the fictional product, with its missions and its laboratory of failures. */
export const deskHome = (props: MissionProps) =>
  missionTickets(props) + failuresSection(props) + automationsSection(props, runSuiteAction(props))
