import { pageHeader } from '../design/components.js'
import type { Props } from './props.js'

/** Permissões. */
export function permissions(_props: Props) {
  return pageHeader({ title: 'Permissões' })
}
