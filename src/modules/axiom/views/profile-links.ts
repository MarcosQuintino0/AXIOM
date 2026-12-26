import type { Workspace } from '../workspace.js'
import { noteLink, sourceLink } from './ticket-source.js'

/** The operator can supply a permalink, never an instruction to fetch the page. */
const origins = ['com', 'eu', 'in', 'com.au', 'jp'].map(
  (region) => 'https://sprints.zoho.' + region,
)

/** The local inbox and the real source can share a workspace. A synthetic ticket has no permalink. */
export function profileLinks(space: Workspace, id: string) {
  if (!space.snapshot.tickets.some((item) => item.id === id)) return ''
  const url = space.profile.ticketUrls?.get(id)
  const original =
    url && !space.options.demo && /^\d+$/.test(id) ? sourceLink({ url, origins }) : ''
  return original + noteLink(id)
}
