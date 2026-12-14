import { setTimeout as delay } from 'node:timers/promises'

import type { Locator, Page } from 'playwright'

import type { SessionName } from './browser-types.js'
import { isObjectLike } from './browser-values.js'

/** Extracts a displayable message from an arbitrary rejection. */
export function errorMessage(cause: unknown): string {
  return isObjectLike(cause) && 'message' in cause ? String(cause.message) : String(cause)
}

/** Validates a declarative session name. */
export function isSessionName(name: unknown): name is SessionName {
  return name === 'primary' || name === 'secondary'
}

/** Reads a mandatory string while retaining the field name in validation errors. */
export function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.length)
    throw new Error(`${field} must be a non-empty string`)
  return value
}

type AriaRole = Parameters<Page['getByRole']>[0]
type WaitState = NonNullable<NonNullable<Parameters<Locator['waitFor']>[0]>['state']>

/** Reject invalid states before starting a wait. A missing state defaults to visibility. */
export function waitState(input: unknown): WaitState {
  const state = input ?? 'visible'
  if (state === 'visible' || state === 'hidden' || state === 'attached' || state === 'detached')
    return state
  throw new Error('wait.state must be visible, hidden, attached or detached')
}

// Playwright can count a misspelled role as zero matches. Keep this list exhaustive at compile time.
const ariaRoles: Record<AriaRole, true> = {
  alert: true,
  alertdialog: true,
  application: true,
  article: true,
  banner: true,
  blockquote: true,
  button: true,
  caption: true,
  cell: true,
  checkbox: true,
  code: true,
  columnheader: true,
  combobox: true,
  complementary: true,
  contentinfo: true,
  definition: true,
  deletion: true,
  dialog: true,
  directory: true,
  document: true,
  emphasis: true,
  feed: true,
  figure: true,
  form: true,
  generic: true,
  grid: true,
  gridcell: true,
  group: true,
  heading: true,
  img: true,
  insertion: true,
  link: true,
  list: true,
  listbox: true,
  listitem: true,
  log: true,
  main: true,
  marquee: true,
  math: true,
  meter: true,
  menu: true,
  menubar: true,
  menuitem: true,
  menuitemcheckbox: true,
  menuitemradio: true,
  navigation: true,
  none: true,
  note: true,
  option: true,
  paragraph: true,
  presentation: true,
  progressbar: true,
  radio: true,
  radiogroup: true,
  region: true,
  row: true,
  rowgroup: true,
  rowheader: true,
  scrollbar: true,
  search: true,
  searchbox: true,
  separator: true,
  slider: true,
  spinbutton: true,
  status: true,
  strong: true,
  subscript: true,
  superscript: true,
  switch: true,
  tab: true,
  table: true,
  tablist: true,
  tabpanel: true,
  term: true,
  textbox: true,
  time: true,
  timer: true,
  toolbar: true,
  tooltip: true,
  tree: true,
  treegrid: true,
  treeitem: true,
}

function isAriaRole(value: string): value is AriaRole {
  return Object.hasOwn(ariaRoles, value)
}

/** Resolve case-insensitive role names without treating typos as an absent element. */
export function targetRole(input: unknown): AriaRole {
  const role = requiredString(input, 'target.role').trim().toLowerCase()
  if (!isAriaRole(role)) throw new Error('Unsupported target.role')
  return role
}

function isViewportDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4096
}

/** Reads a browser viewport within the supported size range. */
export function viewportSize({ width, height }: { width?: unknown; height?: unknown }) {
  if (!isViewportDimension(width) || !isViewportDimension(height)) {
    throw new Error('Viewport width and height must be integers between 1 and 4096')
  }
  return { width, height }
}

/** Reads a fixed browser time with an explicit UTC offset. */
export function clockTime(time: unknown): Date {
  if (
    typeof time !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(time) ||
    !Number.isFinite(Date.parse(time))
  ) {
    throw new Error('time must be an ISO 8601 date-time with Z or a numeric UTC offset')
  }
  return new Date(time)
}

/** Bounds the time spent waiting for an operation and clears the timer on settlement. */
export async function withinTime<T>(
  operation: Promise<T>,
  timeout: number,
  message = 'Execution time budget exhausted',
): Promise<T> {
  const timer = new AbortController()
  const expiry = delay(timeout, undefined, { signal: timer.signal }).then(() => {
    throw new Error(message)
  })
  try {
    return await Promise.race([operation, expiry])
  } finally {
    timer.abort()
  }
}
