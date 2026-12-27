import { notice, pageHeader } from '../design/components.js'
import type { Props } from './props.js'
import { queuePanel } from './qa-setup.js'
import { assistantsSection } from './setup-assistants.js'
import { syncForm } from './shared.js'
import { solution, sourcePanels } from './tests-sources.js'
import { zohoPanel } from './zoho.js'

/** Each gap says what was not read and what to do about it. */
function missing(gaps: string[]) {
  return gaps.map((gap) => notice('warn', solution(gap), { lead: gap })).join('')
}

/** Conexões: where AXIOM reads from and which assistants may run. */
export function connections(props: Props) {
  const { space } = props
  return (
    pageHeader({
      title: space.product ? 'Integrações' : 'Conexões',
      subtitle: 'De onde a AXIOM lê e com qual acesso',
      actionsHtml: syncForm(props),
    }) +
    zohoPanel(props) +
    queuePanel(props) +
    missing(space.snapshot.gaps) +
    sourcePanels(space) +
    assistantsSection(space)
  )
}
