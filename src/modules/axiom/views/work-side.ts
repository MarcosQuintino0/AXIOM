import { code, type Fact, facts, href, panel, textLink } from '../design/components.js'
import { plural } from '../format.js'
import type { Automation } from '../health.js'
import { authorizedOrigin } from '../probes.js'
import type { Workspace } from '../workspace.js'
import { linkLabel } from './zoho.js'

/** The configured lab address, or why it cannot be used. */
export function target(space: Workspace) {
  if (!space.profile.base) return 'Endereço não informado'
  try {
    return authorizedOrigin(space.profile.base)
  } catch {
    return 'Origem inválida · Verifique o perfil'
  }
}

/** A verified connection does not mean any tickets were read. */
function ticketFact(space: Workspace) {
  if (space.product) return linkLabel(space.zohoPending ? 'unverified' : space.zoho?.status().state)
  const simulatedIds = new Set(space.arrivals().map((item) => item.id))
  const read = space.snapshot.tickets.filter((item) => !simulatedIds.has(item.id)).length
  const configured = space.profile.sources.ids.length
  if (read < configured) return `${read} de ${configured} chamados lidos`
  return plural(read, 'chamado lido', 'chamados lidos')
}

function projectFact(items: Automation[]) {
  if (!items.length) return 'Nenhum projeto configurado'
  const read = items.filter((item) => item.runs.length).length
  return `${read} de ${plural(items.length, 'projeto lido', 'projetos lidos')}`
}

/** What the last read of each source proves. */
export function sourcesPanel(space: Workspace, items: Automation[]) {
  const list: Fact[] = [
    { name: 'Zoho Sprints', value: ticketFact(space) },
    { name: 'Pipelines', value: projectFact(items) },
    { name: 'Laboratório', valueHtml: code(target(space)) },
  ]
  const more = textLink({ href: href('connections'), label: 'Conexões', icon: 'arrow' })
  return panel('Fontes', facts(list), more)
}
