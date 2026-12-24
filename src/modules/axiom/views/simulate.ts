import { pageHeader } from '../design/components.js'
import type { Props } from './props.js'

/** Simular chamado. */
export function simulate(_props: Props) {
  return pageHeader({ title: 'Simular chamado' })
}
