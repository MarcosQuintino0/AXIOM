import { notice, pageHeader } from '../design/components.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { solution, sourcePanels } from './tests-sources.js'

/** Each gap says what was not read and what to do about it. */
function missing(gaps: string[]) {
  return gaps.map((gap) => notice('warn', solution(gap), { lead: gap })).join('')
}

/** Integrações. */
export function connections(props: Props) {
  const { space } = props
  return (
    pageHeader({
      title: 'Integrações',
      subtitle: 'O que a AXIOM consegue ler agora',
      actionsHtml: syncForm(props),
    }) +
    missing(space.snapshot.gaps) +
    sourcePanels(space)
  )
}
