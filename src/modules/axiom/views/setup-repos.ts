/** Names and small pieces shared by the repository screens. */
import { code, esc, href, icon, type IconName, textLink, tile } from '../design/components.js'
import type { Repository, Role } from '../products.js'
import type { Workspace } from '../workspace.js'

export const hosts = { github: 'GitHub', gitlab: 'GitLab' } as const
export const roles: Record<Role, string> = { product: 'Código do produto', tests: 'Testes' }

/** Service of a project that comes from the profile. */
export const profileHost = (space: Workspace, project: string): Repository['host'] =>
  space.profile.sources.github?.includes(project) ? 'github' : 'gitlab'

const steps: readonly (readonly [IconName, string])[] = [
  ['branch', 'Original só para leitura'],
  ['flask', 'Cópia sem commit ou push'],
  ['doc', 'Relatório com alterações'],
]

/** The only exception to read-only access, and the way to what it still requires. */
export function performanceLab() {
  const step = ([symbol, text]: (typeof steps)[number], position: number) =>
    `<li>${position ? icon('arrow', 15) : ''}${icon(symbol)}<span>${esc(text)}</span></li>`
  return `<section class="panel"><div class="repo-lab">${tile('perf', 'run')}<div><h2>Laboratório de performance</h2><p>Apenas a análise de performance pode editar uma cópia temporária.</p></div>${textLink({ href: href('isolation'), label: 'Ver isolamento', icon: 'arrow' })}</div><ol class="repo-flow">${steps.map(step).join('')}</ol></section>`
}

/** Text of a folder as it was typed, or what is missing. */
export const folderValue = (folder: string) => (folder ? code(folder) : 'Sem pasta local')
