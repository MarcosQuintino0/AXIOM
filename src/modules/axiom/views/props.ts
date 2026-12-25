import type { Center } from '../center.js'
import type { Workspace } from '../workspace.js'

export interface Props {
  space: Workspace
  /** CSRF token of this server, required by every form. */
  key: string
  id: string
  view: string
  params: URLSearchParams
  /** Every product of this computer and the last message for the person. */
  center?: Center | undefined
}

/** A screen returns the markup placed inside `<main>`. */
export type View = (props: Props) => string
