/** Pieces shared by the QA queue and by the page of one of its tickets. */
import { esc, lucide, type LucideName } from '../design/components.js'
import { plural } from '../format.js'
import { isNonconformity, isQuality, type QueueTicket } from '../zoho/board-model.js'

const typeIcons: readonly (readonly [RegExp, LucideName])[] = [
  [/bug|erro|defeito|falha/, 'bug'],
  [/legal|\blei\b|legisla/, 'book-marked'],
  [/hist[oó]ria|story/, 'book-open'],
  [/tarefa|task/, 'clipboard-check'],
  [/melhoria|evolu|feature|improvement/, 'blocks'],
  [/suporte|atendimento/, 'message-square-text'],
]

/** Kind of the item in the source, always in words. */
export function typeTag({ type }: Pick<QueueTicket, 'type'>) {
  const name = type || 'Tipo não informado'
  const icon = typeIcons.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? 'tags'
  return `<span class="v2-qa-type">${lucide(icon, 15)}${esc(name)}</span>`
}

/** Short fact about an item, beside its title. */
export const tag = (icon: LucideName, label: string, tone = '') =>
  `<span class="v2-qa-tag${tone && ` tone-${esc(tone)}`}">${lucide(icon, 14)}${esc(label)}</span>`

/** What the marks of a title mean. Only a subitem can be a nonconformity. */
export function titleTags(ticket: Pick<QueueTicket, 'title'>, subitem: boolean) {
  const quality = isQuality(ticket) ? tag('telescope', 'Descoberta do QA fora de um teste') : ''
  return (subitem && isNonconformity(ticket) ? tag('triangle-alert', 'NC', 'fail') : '') + quality
}

const initials = (name: string) => {
  const words = name.split(/\s+/).filter(Boolean)
  return [words[0], words.length > 1 ? words.at(-1) : '']
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase()
}

/** Who is responsible, in initials and in words. Nobody is an answer, not an error. */
export function owner({ owners }: Pick<QueueTicket, 'owners'>) {
  const [first, ...others] = owners
  if (!first)
    return `<span class="v2-qa-owner">${lucide('user-round', 16)}<span>Sem responsável</span></span>`
  const more = others.length ? ` e mais ${plural(others.length, 'pessoa', 'pessoas')}` : ''
  return `<span class="v2-qa-owner" title="${esc(owners.join(', '))}"><b aria-hidden="true">${esc(initials(first))}</b><span>${esc(first + more)}</span></span>`
}

/** The code opens the ticket in Zoho. Without a known address it is only text. */
export function codeLink({ code, url }: Pick<QueueTicket, 'code' | 'url'>) {
  if (!url) return `<b class="v2-qa-code">${esc(code)}</b>`
  return `<a class="v2-qa-code" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Abrir no Zoho">${esc(code)}${lucide('external-link', 13)}<span class="sr"> (abre no Zoho, em outra aba)</span></a>`
}
