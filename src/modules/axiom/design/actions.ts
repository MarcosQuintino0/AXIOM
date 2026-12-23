import { esc } from './html.js'
import { icon, type IconName } from './icons.js'

export type ButtonKind = 'primary' | 'secondary' | 'quiet' | 'danger'

export interface ButtonProps {
  label: string
  kind?: ButtonKind
  icon?: IconName
  full?: boolean
}

const classes = ({ kind = 'secondary', full }: ButtonProps) =>
  'btn btn-' + kind + (full ? ' btn-full' : '')
const content = (props: ButtonProps) => (props.icon ? icon(props.icon) : '') + esc(props.label)

/** A button that changes something. Secondary unless a kind is given. */
export function button(
  props: ButtonProps & { type?: 'submit' | 'button'; id?: string; disabled?: boolean },
) {
  const id = props.id ? ` id="${esc(props.id)}"` : ''
  const disabled = props.disabled ? ' disabled' : ''
  return `<button type="${props.type ?? 'submit'}" class="${classes(props)}"${id}${disabled}>${content(props)}</button>`
}

/** A link that looks like a button: it takes the person to another page. */
export function linkButton(props: ButtonProps & { href: string }) {
  return `<a class="${classes(props)}" href="${esc(props.href)}">${content(props)}</a>`
}

/** An inline action link, such as a panel aside or the way back. */
export function textLink(props: { href: string; label: string; icon?: 'arrow' | 'back' }) {
  const before = props.icon === 'back' ? icon('back', 15) : ''
  const after = props.icon === 'arrow' ? icon('arrow', 15) : ''
  return `<a class="link" href="${esc(props.href)}">${before}${esc(props.label)}${after}</a>`
}

export interface FormProps extends ButtonProps {
  csrf: string
  id: string
  op: string
  bodyHtml?: string
}

/** A POST form with the hidden fields the server requires and one submit button. */
export function form({ id, ...props }: FormProps) {
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${esc(value)}">`
  return `<form method="post" action="/">${hidden('csrf', props.csrf)}${hidden('id', id)}${hidden('op', props.op)}${props.bodyHtml ?? ''}${button(props)}</form>`
}
