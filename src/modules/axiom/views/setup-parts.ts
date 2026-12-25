/** Pieces shared by the screens of the "Configurar" group. */
import { esc, icon, type IconName, type Tone } from '../design/components.js'
import type { Props } from './props.js'

/** Status of something that is not a pipeline, run, check or source. Icon and word together. */
export function mark(tone: Tone, name: IconName, label: string) {
  return `<span class="badge tone-${tone}">${icon(name, 15)}${esc(label)}</span>`
}

/** Value sent with a form that the person does not edit. */
export const hidden = (name: string, value: string) =>
  `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`

/** What the person had typed in the operation that failed, so that nothing is lost. */
export function typed({ center, params }: Props, op: string) {
  const values = center?.notice(params.get('notice'))?.values
  return values?.get('op') === op ? values : undefined
}
