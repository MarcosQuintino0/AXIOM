import { createHash } from 'node:crypto'

/**
 * One Sprints item: the workspace slug, the decimal numbers without their P and I prefixes, and the
 * internal identifier that the API gives to the item. Local numbers may repeat, the identifier not.
 */
export interface MediaTarget {
  workspace: string
  projectNo: string
  itemNo: string
  itemId: string
}

/** Image that the caller already found through the API. `id` is a SHA-256 in hexadecimal. */
export interface MediaRef {
  kind: 'attachment' | 'inline'
  id: string
  size?: number
}

/** Validated image, kept only in memory. */
export interface MediaImage {
  id: string
  mime: 'image/png' | 'image/jpeg'
  body: Buffer
}

/** Bounds of one operation. Times are in milliseconds and sizes in bytes. */
export interface Limits {
  loginMs: number
  readMs: number
  pageMs: number
  settleMs: number
  pollMs: number
  images: number
  imageBytes: number
  totalBytes: number
}

/** Bounds used outside tests. */
export const defaultLimits: Limits = {
  loginMs: 10 * 60_000,
  readMs: 3 * 60_000,
  pageMs: 30_000,
  settleMs: 15_000,
  pollMs: 250,
  images: 20,
  imageBytes: 10 * 1024 * 1024,
  totalBytes: 40 * 1024 * 1024,
}

/** The saved session is missing, unusable or signed out. Callers compare the message. */
export class LoginRequired extends Error {
  constructor() {
    super('login')
  }
}

const slugPattern = /^[a-z0-9][a-z0-9_-]{0,99}$/i
const numberPattern = /^\d{1,12}$/
const itemIdPattern = /^\d{1,30}$/
const productPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const hashPattern = /^[0-9a-f]{64}$/
const resourcePattern = /^[\w-]{1,200}$/
const site = 'https://sprints.zoho.com'

/** Reject product identifiers that could reach another file. */
export function checkProduct(product: string): void {
  if (typeof product !== 'string' || product.length > 40 || !productPattern.test(product))
    throw new Error('Invalid product.')
}

/** Reject anything that could change the fixed item address or the element selector. */
export function checkTarget(target: MediaTarget): void {
  const valid =
    slugPattern.test(target.workspace) &&
    numberPattern.test(target.projectNo) &&
    numberPattern.test(target.itemNo) &&
    itemIdPattern.test(target.itemId)
  if (!valid) throw new Error('Invalid item.')
}

/** Reject malformed references and requests above the limits before opening a browser. */
export function checkRefs(refs: readonly MediaRef[], limits: Limits): void {
  const validSize = (size: number | undefined) =>
    size === undefined || (Number.isSafeInteger(size) && size > 0)
  const valid = (ref: MediaRef) =>
    (ref.kind === 'attachment' || ref.kind === 'inline') &&
    hashPattern.test(ref.id) &&
    validSize(ref.size)
  if (refs.length > limits.images || !refs.every(valid)) throw new Error('Invalid references.')
}

/** Fragment shared by every tab of one item. */
export const itemPath = (target: MediaTarget): string =>
  `P${target.projectNo}/itemdetails/I${target.itemNo}/`

/** Fixed address of one tab of the item. */
export const itemUrl = (
  target: MediaTarget,
  tab: 'details' | 'attachments' | 'description',
): string => `${site}/workspace/${target.workspace}#${itemPath(target)}${tab}`

/** Whether a host is zoho.com or one of its subdomains. */
export const zohoHost = (host: string): boolean => host === 'zoho.com' || host.endsWith('.zoho.com')

function downloadAddress(url: URL) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  if (url.hostname === 'docs.zoho.com') return url.pathname === '/api/v2/files/download'
  return (
    url.hostname === 'download-accl.zoho.com' &&
    (url.pathname === '/download' || url.pathname === '/webdownload') &&
    url.searchParams.get('x-service') === 'EX'
  )
}

/**
 * Hash the resource identifier of an authorized Zoho image address.
 * Any other address, including previews and thumbnails, yields `undefined`.
 */
export function mediaId(url: string): string | undefined {
  if (typeof url !== 'string' || url.length > 8192 || !URL.canParse(url)) return undefined
  const address = new URL(url)
  if (!downloadAddress(address)) return undefined
  const query = address.searchParams
  if (/preview|thumb/i.test(query.get('x-cli-msg') ?? '')) return undefined
  const resource = query.get('resourceId') || query.get('event-id')?.split('_')[0]
  if (!resource || !resourcePattern.test(resource)) return undefined
  return createHash('sha256').update(resource).digest('hex')
}
