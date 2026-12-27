/** A status of the project chosen as a column of the QA queue. */
export interface BoardStatus {
  id: string
  name: string
}
export interface Team {
  id: string
  name: string
  /** Name of the workspace in the address of Zoho, or empty when it is not known. */
  workspace: string
}
export interface Project {
  id: string
  name: string
  number: number
}
/** What one product follows in Zoho. It holds identifiers and names, never tickets or secrets. */
export interface Board {
  team: Team
  project: Project
  /** Start of the visible codes, such as `DEMO`, or empty. */
  prefix: string
  /** Kanban boards keep their items in one hidden sprint. */
  sprint: string
  backlog: BoardStatus
  active: BoardStatus
}
export type Column = 'backlog' | 'active'

export interface QueueTicket {
  /** Internal identifier of Zoho. It does not change when the ticket moves. */
  id: string
  number: number
  /** Code that a person recognises, such as `DEMO-I128`. */
  code: string
  title: string
  status: BoardStatus
  type: string
  /** Names of who is responsible. Empty when nobody is. */
  owners: string[]
  /** Item above this one, or empty. */
  parent: string
  /** Address of the ticket for a person, or empty when the workspace is not known. */
  url: string
}
export interface BoardTicket extends QueueTicket {
  column: Column
}
export interface BoardReading {
  tickets: BoardTicket[]
  /** The source has more tickets than what was read. */
  partial: boolean
  /** Moment of the reading. */
  readAt: string
}

export interface Comment {
  id: string
  author: string
  /** ISO date, or empty when the source did not tell it. */
  date: string
  text: string
}
export interface Attachment {
  name: string
  /** Such as `png`, in lower case, or empty. */
  extension: string
  image: boolean
  /** As the source wrote it. */
  size: string
}
/** Everything that was read about one item, the ticket itself or one of its subitems. */
export interface ItemRecord extends QueueTicket {
  description: string
  /** Names of images inside the description. */
  images: string[]
  comments: Comment[]
  attachments: Attachment[]
  /** What could not be read, in words for a person. */
  gaps: string[]
}
export interface TicketDetails extends ItemRecord {
  /** Quantity of releases, or undefined when the source did not tell it. */
  releases: number | undefined
  /** Visible release links for this reading only. A refreshed ticket starts without them. */
  confirmedReleases?: readonly string[]
  /** Version found in the history. It may no longer be the current one. */
  pastVersion: { name: string; date: string } | undefined
  children: ItemRecord[]
  readAt: string
}

/** Title marks of the team. Both live in the title and none of them is a type of item. */
export const isQuality = ({ title }: Pick<QueueTicket, 'title'>) => /\[\s*quality\s*\]/i.test(title)
/** Only a subitem may be a nonconformity. */
export const isNonconformity = ({ title }: Pick<QueueTicket, 'title'>) =>
  /\[\s*nc\s*\]/i.test(title)

/** Comparable form of a name: no accents, case, punctuation or the word `de`. */
export const plainName = (name: string) =>
  name
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .replaceAll(/\bde\b/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()

const ended =
  /^(?:conclui|fechad|finalizad|encerrad|resolvid|corrigid|aprovad|validad|homologad|cancelad|entregue|closed|done|resolved|cancell?ed|completed)/
/** Guess from the name of the status. Without a clear end, the item counts as open. */
export const looksEnded = ({ status }: Pick<QueueTicket, 'status'>) =>
  ended.test(plainName(status.name))
