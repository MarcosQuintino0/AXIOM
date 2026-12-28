/** Addresses of screens and operations, compared without running the product. */
import { posix } from 'node:path'

import type { SourceFile } from './sources.js'

export const html = /\.html?$/i

/** Address with one slash at the start and none at the end. */
export const addressOf = (value: string) =>
  ('/' + value.replace(/^\.?\/+/, '')).replace(/(?<=.)\/+$/, '')

/** Addresses that usually belong to the API, to files or to its documentation. */
export const isReserved = (path: string) =>
  /^\/(?:api|v\d+|graphql|docs?|assets|static)(?:\/|$)/i.test(path)

const isOpen = (path: string) => path.includes('*') || path.includes('..')
const isFile = (path: string) => /\.[a-z0-9]{1,5}$/i.test(path) && !html.test(path)

/** Address that a person can open as a screen, even when its start is usually reserved. */
export function pageAddress(value: string) {
  const path = addressOf(value)
  return isOpen(path) || isFile(path) ? undefined : path
}

/** Address of a screen, or undefined for files, API addresses and open patterns. */
export function screenPath(value: string) {
  const path = pageAddress(value)
  return path === undefined || isReserved(path) ? undefined : path
}

/**
 * Comparable address: `:id`, `{id}`, `[id]` and `<id>` are the same variable part. A colon after
 * the variable is an action of the operation, such as `/pedidos/{id}:cancelar`, and stays.
 */
export const comparablePath = (path: string) =>
  path
    .replaceAll(/(?<=^|[/.-]):\w+|\{[^}]*\}|\[+[^\]]*\]+|<[^>]*>/g, '{}')
    .replace(/(?<=.)\/+$/, '')

const variable = /^[:{[<]/
/** Fixed parts of an address, without the variable ones. */
export const segmentsOf = (path: string) =>
  path.split('/').filter((part) => part && !variable.test(part))
/** Whether the address opens one record. */
export const endsInVariable = (path: string) => variable.test(path.split('/').at(-1) ?? '')

/** Folder that a server publishes, when the path of the file shows it. */
const published = /^(?:.*\/)?(?:public|static|www|src)\//
/** Address of a page, from the folder that the server publishes. */
export const pagePath = (file: SourceFile) => file.path.replace(published, '')

/** Address of a link in a page. A relative one starts at the folder of the page. */
export function linkAddress(file: SourceFile, value: string) {
  if (value.startsWith('/') || !published.test(file.path)) return value
  return posix.join('/', posix.dirname(pagePath(file)), value)
}

/** Repository of a file, from its key. */
export const repositoryOf = (file: SourceFile) => file.key.slice(0, -file.path.length - 1)

/** One application: a repository, or one of the applications that it keeps in separate folders. */
export function scopeOf(file: SourceFile) {
  const folder = /^(?:apps|applications|frontends)\/[^/]+(?=\/)/i.exec(file.path)?.[0]
  return folder ? `${repositoryOf(file)}/${folder}` : repositoryOf(file)
}
