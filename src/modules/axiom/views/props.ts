import type { Workspace } from '../workspace.js'

export interface Props {
  space: Workspace
  /** CSRF token of this server, required by every form. */
  key: string
  id: string
  view: string
  params: URLSearchParams
}

/** A screen returns the markup placed inside `<main>`. */
export type View = (props: Props) => string
