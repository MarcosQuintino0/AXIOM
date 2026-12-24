/** Pieces shared by the screens about automations, runs and repositories. */
import { empty, esc, href, icon, linkButton } from '../design/components.js'
import type { Automation } from '../health.js'

/** A panel whose only content is a table that already has its own accessible name. */
export const sheet = (bodyHtml: string) =>
  `<section class="panel tests-sheet">${bodyHtml}</section>`

/** The test type, or the repository name when two repositories share the same type. */
export function displayName(item: Automation, all: Automation[]) {
  const repeated = all.filter((other) => other.kind.label === item.kind.label).length > 1
  return repeated ? item.project : item.kind.label
}

/** Icon of the test type beside trusted markup that names it. */
export function withKind(item: Automation, contentHtml: string) {
  return `<span class="kind">${icon(item.kind.icon)}${contentHtml}</span>`
}

/** Text that must stay on one line, such as a date in a table. */
export const fixed = (text: string) => `<span class="fixed">${esc(text)}</span>`

/** Shown when the profile has no project to read. */
export const noProjects = () =>
  sheet(
    empty({
      title: 'Nenhuma automação configurada.',
      text: 'Inclua os projetos do GitLab no perfil local e reinicie a AXIOM.',
      actionHtml: linkButton({ href: href('connections'), label: 'Ver integrações' }),
    }),
  )
