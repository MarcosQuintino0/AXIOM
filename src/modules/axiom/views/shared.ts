import { form } from '../design/components.js'
import type { Props } from './props.js'

/** The manual read of every configured source. */
export const syncForm = ({ key }: Props) =>
  form({ csrf: key, id: '', op: 'sync', label: 'Sincronizar', icon: 'sync' })
