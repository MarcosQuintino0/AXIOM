/** Place of the person in the list of investigations, kept in the address of each page. */
import { href } from './design/html.js'

export type Origin = 'tickets' | 'automations'
const groupNames = ['waiting', 'running', 'done', 'cancelled'] as const
export type Group = (typeof groupNames)[number]

export interface Place {
  /** Only one situation, or empty for all of them. */
  state: Group | ''
  words: string
}

/** Read the filters of an address. An unknown situation means no filter. */
export function placeOf(params: URLSearchParams): Place {
  const asked = params.get('state')
  return {
    state: groupNames.find((name) => name === asked) ?? '',
    words: (params.get('q') ?? '').trim().slice(0, 100),
  }
}

/** Take the filters along to another page of the panel. */
export function withPlace(address: string, { state, words }: Place) {
  const params = new URLSearchParams(address)
  if (state) params.set('state', state)
  if (words) params.set('q', words)
  return '?' + params.toString()
}

/** Address of a page of the panel with its query and the filters of the page that links to it. */
export const placedHref = (
  params: URLSearchParams,
  view: string,
  query: Parameters<typeof href>[1] = {},
) => withPlace(href(view, query), placeOf(params))

/** Address of the list, as the person left it. */
export const listAddress = (origin: Origin, place: Place) =>
  withPlace(href('missions', { origin }), place)

/**
 * An operation that stays in the same investigation keeps the filters of the page that sent it.
 * Any other page opens as the operation asked.
 */
export function returnedTo(target: string, back: string) {
  if (!target.startsWith('?')) return target
  const next = new URLSearchParams(target)
  const last = new URLSearchParams(back)
  const place = placeOf(last)
  const id = next.get('id')
  const same = id && id === last.get('id')
  return same && (place.state || place.words) ? withPlace(target, place) : target
}
