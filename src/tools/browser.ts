import type { Server } from 'node:http'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util'
import type { APIRequest, Browser, BrowserContext, Locator, Page } from 'playwright'
import { createNetworkControls } from './network-controls.js'
import {
  allowsResponseRedirect,
  installNetworkPolicy,
  localUrl,
  lookupLoopback,
  originProxy,
} from './browser-origin.js'
import { assertionComparator, isRecord, liveReference, savedValue } from './browser-values.js'

export { inspectPending, interruptedChecks } from './browser-diagnostics.js'

const responseLimit = 256 * 1024
const snapshotLimit = 12_000
const logLimit = 80
const valueActions = new Set([
  'formAudit',
  'api',
  'assert',
  'database',
  'download',
  'select',
  'snapshot',
  'text',
  'cells',
  'controls',
  'geometry',
  'networkWait',
  'inspect',
])
const sessionOptions = ['timezoneId', 'time', 'width', 'height']

type SessionName = 'primary' | 'secondary'
type NetworkControls = ReturnType<typeof createNetworkControls>

/** A declarative step whose action-specific fields are validated during execution. */
export type ExperimentStep = Record<string, unknown>

/** Reads an approved database projection requested by an experiment step. */
export type DatabaseReader = (step: ExperimentStep) => unknown

/** Inputs to a browser experiment. Steps are validated as they run. */
export interface ExperimentOptions {
  url?: unknown
  steps?: readonly unknown[] | undefined
  outDir?: string | undefined
  timeoutMs?: number | undefined
  databaseReader?: DatabaseReader | undefined
}

interface ExperimentStage {
  step: number
  action: string
  session?: SessionName | undefined
}

/** Output from a completed step, including its optional saved value. */
export interface ExperimentObservation extends ExperimentStage {
  durationMs: number
  value: unknown
  saveAs: string | undefined
}

interface AssertionDetails {
  operator: string
  actual: unknown
  expected: unknown
}

/** Details of the failed assertion or execution stage. */
export interface ExperimentError extends ExperimentStage, Partial<AssertionDetails> {
  durationMs: number
  message: string
}

/** Paths to the evidence files written during an experiment. */
export interface ExperimentArtifacts {
  screenshot?: string
  trace?: string
  traces?: Partial<Record<SessionName, string>>
  log?: string
}

/** A browser, proxy, or evidence collection event. */
export interface ExperimentLog {
  type: string
  message: string
}

/** Evidence and outcome for a single experiment run. */
export interface ExperimentResult {
  status: 'passed' | 'failed' | 'error'
  observations: ExperimentObservation[]
  finalSnapshot: Awaited<ReturnType<typeof snapshot>> | undefined
  error: ExperimentError | undefined
  unsettledNetwork: { session: SessionName; message: string }[] | undefined
  artifacts: ExperimentArtifacts
  logs: ExperimentLog[]
  droppedLogs: number
  durationMs: number
}

interface BrowserSession {
  name: SessionName
  network: NetworkControls
  context?: BrowserContext
  traceStarted?: boolean
  page?: Page
}

interface StepContext {
  page: Page
  context: BrowserContext
  network: NetworkControls
  base: URL
  saved: ReadonlyMap<string, unknown>
  directory: string
  index: number
  timeout: number
  databaseReader: DatabaseReader | undefined
}

class AssertionFailure extends Error {
  readonly details: AssertionDetails

  constructor(operator: string, actual: unknown, expected: unknown) {
    super(`Assertion ${operator} did not match`)
    this.details = { operator, actual, expected }
  }
}

function errorMessage(cause: unknown): string {
  return isRecord(cause) && 'message' in cause ? String(cause.message) : String(cause)
}

function isSessionName(name: unknown): name is SessionName {
  return name === 'primary' || name === 'secondary'
}

function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || !value.length)
    throw new Error(`${field} must be a non-empty string`)
  return value
}

function isViewportDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4096
}

function viewportSize({ width, height }: { width?: unknown; height?: unknown }) {
  if (!isViewportDimension(width) || !isViewportDimension(height)) {
    throw new Error('Viewport width and height must be integers between 1 and 4096')
  }
  return { width, height }
}

function clockTime(time: unknown) {
  if (
    typeof time !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(time) ||
    !Number.isFinite(Date.parse(time))
  ) {
    throw new Error('time must be an ISO 8601 date-time with Z or a numeric UTC offset')
  }
  return new Date(time)
}

async function withinTime<T>(operation: Promise<T>, timeout: number): Promise<T> {
  const timer = new AbortController()
  const expiry = delay(timeout, undefined, { signal: timer.signal }).then(() => {
    throw new Error('Execution time budget exhausted')
  })
  try {
    return await Promise.race([operation, expiry])
  } finally {
    timer.abort()
  }
}

function locatorFor(page: Page, input: unknown): Locator {
  if (typeof input === 'string') return page.locator(`css=${requiredString(input, 'target')}`)
  const target = isRecord(input) ? input : undefined
  if (target?.css !== undefined)
    return page.locator(`css=${requiredString(target.css, 'target.css')}`)
  if (target?.testId !== undefined)
    return page.getByTestId(requiredString(target.testId, 'target.testId'))

  const exact = target?.exact ?? true
  if (typeof exact !== 'boolean') throw new Error('target.exact must be a boolean')
  if (target?.role !== undefined) {
    const name = target.name === undefined ? undefined : requiredString(target.name, 'target.name')
    // Playwright validates ARIA roles when it resolves the selector.
    const role = requiredString(target.role, 'target.role') as Parameters<Page['getByRole']>[0]
    return page.getByRole(role, { ...(name === undefined ? {} : { name }), exact })
  }
  if (target?.label !== undefined)
    return page.getByLabel(requiredString(target.label, 'target.label'), { exact })
  if (target?.text !== undefined)
    return page.getByText(requiredString(target.text, 'target.text'), { exact })
  throw new Error('A CSS, role, label, text, or testId target is required')
}

async function snapshot(page: Page, base: URL, timeout: number) {
  const url = localUrl(page.url(), base).href
  const aria = await page.locator('body').ariaSnapshot({ timeout })
  return {
    url,
    title: await page.title(),
    aria: aria.slice(0, snapshotLimit),
    truncated: aria.length > snapshotLimit,
  }
}

function apiBody(value: unknown, saved: ReadonlyMap<string, unknown>): unknown {
  const resolved = savedValue(value, saved)
  if (resolved !== value) return resolved
  if (Array.isArray(value)) return value.map((item) => apiBody(item, saved))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, apiBody(item, saved)]),
    )
  }
  return value
}

function apiUrl(step: ExperimentStep, base: URL, saved: ReadonlyMap<string, unknown>) {
  const url = localUrl(step.url, base)
  if (step.pathSegments !== undefined) {
    if (!Array.isArray(step.pathSegments) || !step.pathSegments.length) {
      throw new Error('api.pathSegments must be a non-empty array')
    }
    const segments = step.pathSegments.map((operand) => {
      const value = savedValue(operand, saved)
      if (
        !(
          typeof value === 'string' ||
          (typeof value === 'number' && Number.isSafeInteger(value))
        ) ||
        value === '' ||
        value === '.' ||
        value === '..'
      ) {
        throw new Error(
          'API path segments must be non-empty strings or safe integers and cannot be . or ..',
        )
      }
      return encodeURIComponent(String(value))
    })
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${segments.join('/')}`
  }
  if (step.query !== undefined) {
    if (!step.query || typeof step.query !== 'object' || Array.isArray(step.query)) {
      throw new Error('api.query must be an object')
    }
    for (const [key, operand] of Object.entries(step.query)) {
      const value = savedValue(operand, saved)
      if (
        typeof value !== 'string' &&
        typeof value !== 'boolean' &&
        !(typeof value === 'number' && Number.isFinite(value))
      ) {
        throw new Error('API query values must be strings, booleans, or finite numbers')
      }
      url.searchParams.set(key, String(value))
    }
  }
  return localUrl(url.href, base)
}

async function locatorValue(locator: Locator, property: unknown, timeout: number) {
  switch (property) {
    case 'visible':
      return locator.isVisible()
    case 'count':
      return locator.count()
    case 'text':
      return (await locator.innerText({ timeout })).trim()
    case 'texts':
      return (await locator.allInnerTexts()).map((value) => value.trim())
    case 'value':
      return locator.inputValue({ timeout })
    case 'checked':
      return locator.isChecked({ timeout })
    default:
      throw new Error(`Unknown target property: ${property}`)
  }
}

async function readGeometry(locator: Locator, timeout: number) {
  return locator.evaluate(
    (node) => {
      const { x, y, width, height, left, right, top, bottom } = node.getBoundingClientRect()
      const { clientWidth, clientHeight, scrollWidth, scrollHeight } = node
      const viewport = {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      }
      const outside = {
        x: left < 0 || right > viewport.width,
        y: top < 0 || bottom > viewport.height,
      }
      const clipped = { x: false, y: false }
      const clippingOverflow = ['hidden', 'clip', 'auto', 'scroll']
      for (
        let parent = node.parentElement;
        parent && parent !== document.documentElement;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent)
        if (style.display === 'contents' || style.display === 'inline') continue
        const bounds = parent.getBoundingClientRect()
        const parentLeft = bounds.left + parent.clientLeft
        const parentTop = bounds.top + parent.clientTop
        clipped.x ||=
          clippingOverflow.includes(style.overflowX) &&
          (left < parentLeft || right > parentLeft + parent.clientWidth)
        clipped.y ||=
          clippingOverflow.includes(style.overflowY) &&
          (top < parentTop || bottom > parentTop + parent.clientHeight)
      }
      return {
        viewport,
        rect: { x, y, width, height },
        client: { width: clientWidth, height: clientHeight },
        scroll: { width: scrollWidth, height: scrollHeight },
        overflow: {
          x: Math.max(0, scrollWidth - clientWidth),
          y: Math.max(0, scrollHeight - clientHeight),
        },
        outside,
        clipped,
      }
    },
    undefined,
    { timeout },
  )
}

function parseCsv(source: string): string[][] {
  const csv = source.replace(/^\uFEFF/, '')
  if (!csv) return []
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoting = false
  let closed = false

  for (let index = 0; index < csv.length; index++) {
    const char = csv.charAt(index)
    if (quoting) {
      if (char !== '"') field += char
      else if (csv[index + 1] === '"') {
        field += char
        index++
      } else {
        quoting = false
        closed = true
      }
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(field)
      field = ''
      closed = false
      if (char !== ',') {
        if (char === '\r' && csv[index + 1] === '\n') index++
        rows.push(row)
        row = []
      }
    } else if (closed || (char === '"' && field.length)) {
      throw new Error('Invalid CSV quoting')
    } else if (char === '"') {
      quoting = true
    } else {
      field += char
    }
  }
  if (quoting) throw new Error('Unclosed CSV field')
  if (row.length || field.length || closed) rows.push([...row, field])
  return rows
}

async function readApi(context: BrowserContext, step: ExperimentStep, url: URL, timeout: number) {
  const method = step.method ?? 'GET'
  const format = step.format ?? 'json'
  if (format !== 'csv' && format !== 'json' && format !== 'text') throw Error('Unknown API format')
  if (
    typeof method !== 'string' ||
    !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
  )
    throw new Error('Unsupported HTTP method')
  if (['GET', 'HEAD'].includes(method) && Object.hasOwn(step, 'body'))
    throw new Error(`${method} cannot include a body`)

  const data = JSON.stringify(step.body)
  const response = await context.request.fetch(url.href, {
    method,
    ...(data === undefined ? {} : { data }),
    timeout,
    maxRedirects: 0,
    headers: {
      Accept: format === 'text' ? '*/*' : format === 'csv' ? 'text/csv' : 'application/json',
      'Content-Type': 'application/json',
    },
  })
  try {
    const content = await response.body()
    if (content.length > responseLimit) throw new Error('API response exceeds 256 KiB')
    const text = content.toString('utf8')
    if (format === 'text') return { status: response.status(), body: text }
    const body: unknown = !content.length
      ? null
      : format === 'csv'
        ? parseCsv(text)
        : JSON.parse(text)
    return { status: response.status(), body }
  } finally {
    await response.dispose()
  }
}

async function runStep(
  step: ExperimentStep,
  { page, context, network, base, saved, directory, index, timeout, databaseReader }: StepContext,
): Promise<unknown> {
  const action = requiredString(step?.action, 'action')
  const target = () => locatorFor(page, step.target)
  switch (action) {
    case 'snapshot':
      return snapshot(page, base, timeout)
    case 'clock':
      await page.clock.setFixedTime(clockTime(step.time))
      return
    case 'viewport':
      await page.setViewportSize(viewportSize({ width: step.width, height: step.height }))
      return
    case 'offline':
      if (typeof step.enabled !== 'boolean') throw new Error('offline.enabled must be a boolean')
      await context.setOffline(step.enabled)
      network.setOffline(step.enabled)
      return
    case 'formAudit': {
      const { formAudit } = await import('./form-audit.js')
      return formAudit(step.target ? target() : page.locator('body'), timeout)
    }
    case 'inspect': {
      const { inspect } = await import('./inspect.js')
      return inspect(target(), timeout)
    }
    case 'geometry':
      return readGeometry(step.target === undefined ? page.locator('html') : target(), timeout)
    case 'network':
      network.arm({ rule: step.rule, url: step.url, effect: step.effect, ms: step.ms })
      return
    case 'networkWait':
      return network.wait({ rule: step.rule, state: step.state }, timeout)
    case 'networkRelease':
      network.release(step.rule)
      return
    case 'navigate': {
      const url = localUrl(step.url, new URL(page.url()))
      localUrl(url.href, base)
      await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout })
      return
    }
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout })
      return
    case 'click':
      await target().click({ timeout })
      return
    case 'fill': {
      if (typeof step.value !== 'string') throw new Error('fill.value must be a string')
      await target().fill(step.value, { timeout })
      return
    }
    case 'select': {
      const values: unknown[] = Array.isArray(step.value) ? step.value : [step.value]
      if (!values.every((value) => typeof value === 'string'))
        throw new Error('select.value must be a string or array of strings')
      return await target().selectOption(
        values.map((value) => ({ value })),
        { timeout },
      )
    }
    case 'check': {
      const checked = step.checked ?? true
      if (typeof checked !== 'boolean') throw new Error('check.checked must be a boolean')
      await target().setChecked(checked, { timeout })
      return
    }
    case 'press':
      await target().press(requiredString(step.key, 'press.key'), { timeout })
      return
    case 'wait': {
      if (Object.hasOwn(step, 'changedFrom')) {
        const previous = savedValue(step.changedFrom, saved)
        if (
          typeof previous !== 'string' ||
          !step.target ||
          step.ms !== undefined ||
          step.state !== undefined
        )
          throw new Error(
            'wait.changedFrom requires prior text and a unique target, without ms or state',
          )
        const field = target()
        const end = performance.now() + timeout
        while (performance.now() < end) {
          await field.waitFor({ state: 'visible', timeout: Math.max(1, end - performance.now()) })
          const value = await locatorValue(field, 'text', Math.max(1, end - performance.now()))
          if (value && value !== previous.trim()) return value
          await delay(40)
        }
        throw new Error('Text transition not observed within the remaining budget')
      }
      if (step.target !== undefined) {
        // The locator validates its supported wait states.
        type WaitState = NonNullable<NonNullable<Parameters<Locator['waitFor']>[0]>['state']>
        const state = (step.state ?? 'visible') as WaitState
        await target().waitFor({ timeout, state })
        return
      }
      if (
        typeof step.ms !== 'number' ||
        !Number.isInteger(step.ms) ||
        step.ms < 0 ||
        step.ms >= timeout ||
        step.ms > 4000
      ) {
        throw new Error('wait.ms must be within the remaining budget and between 0 and 4000')
      }
      await delay(step.ms)
      return
    }
    case 'text':
      return locatorValue(target(), step.all ? 'texts' : 'text', timeout)
    case 'controls': {
      const container = step.target ? target() : page.locator('body')
      return container.evaluate(
        (root) => {
          const selectors = {
            forElement(element: Element) {
              const path = []
              for (let node: Element | null = element; node; node = node.parentElement) {
                if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) {
                  path.unshift('#' + CSS.escape(node.id))
                  break
                }
                const index = node.parentElement
                  ? [...node.parentElement.children].indexOf(node) + 1
                  : 1
                path.unshift(node.localName + ':nth-child(' + index + ')')
              }
              return path.join('>')
            },
          }
          const visible = [
            ...root.querySelectorAll<
              HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement
            >('input:not([type=hidden]),textarea,select,button'),
          ].filter(
            (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible',
          )
          const controls = visible.slice(0, 32).map((el) => ({
            type: el.type,
            disabled: el.disabled,
            label: (
              el.getAttribute('aria-label') ||
              el.labels?.[0]?.innerText ||
              (el.tagName === 'BUTTON'
                ? el.innerText
                : 'placeholder' in el
                  ? el.placeholder
                  : undefined) ||
              ''
            )
              .trim()
              .slice(0, 100),
            css: selectors.forElement(el).slice(0, 500),
          }))
          return { count: visible.length, controls }
        },
        undefined,
        { timeout },
      )
    }
    case 'cells': {
      const row = target()
      await row.waitFor({ state: 'visible', timeout })
      const values = await row
        .locator(':scope > td, :scope > th, :scope > [role="cell"], :scope > [role="gridcell"]')
        .allInnerTexts()
      if (!values.length) throw new Error('Expected one identifiable row with direct table cells')
      return values.map((v) => v.trim())
    }
    case 'assert': {
      const operator = step.operator
      const compare = assertionComparator(operator)
      if (typeof operator !== 'string' || !compare)
        throw new Error(`Unknown assertion operator: ${step.operator}`)
      if (!Object.hasOwn(step, 'actual') || !Object.hasOwn(step, 'expected'))
        throw new Error('assert requires actual and expected')
      const operand = step.actual
      const live = liveReference(operand)
      const expected = savedValue(step.expected, saved)
      if (Object.hasOwn(step, 'eventuallyMs')) {
        const window = step.eventuallyMs
        if (
          !live ||
          typeof window !== 'number' ||
          !Number.isInteger(window) ||
          window < 200 ||
          window > 3500
        )
          throw new Error('eventuallyMs requires a live target and 200 to 3500 ms')
        if (timeout <= window + 50) throw new Error('Insufficient budget for observation window')
        // Only read the DOM again. Never repeat an interaction or API request.
        const field = locatorFor(page, operand.target)
        const end = performance.now() + window
        let since = 0
        let previous: unknown
        let samples = 0
        while (true) {
          // The last poll starts at the deadline. Reserve the 50 ms already
          // budgeted above for its DOM round trip, including timer jitter.
          const actual = await locatorValue(
            field,
            operand.property ?? 'text',
            Math.max(1, end + 50 - performance.now()),
          )
          const now = performance.now()
          if (!samples || !isDeepStrictEqual(actual, previous)) since = now
          previous = actual
          samples++
          const stable = now - since >= 100
          const matches = compare(actual, expected)
          if (stable && matches) return { operator, actual, expected, samples }
          if (now >= end) {
            if (!stable) throw new Error('Unstable observation at the end of the assertion window')
            throw new AssertionFailure(operator, actual, expected)
          }
          await delay(Math.min(45, Math.ceil(end - now)))
        }
      }
      const actual = live
        ? await locatorValue(locatorFor(page, operand.target), operand.property ?? 'text', timeout)
        : savedValue(operand, saved)
      if (!compare(actual, expected)) throw new AssertionFailure(operator, actual, expected)
      return { operator, actual, expected }
    }
    case 'api': {
      if (step.resolveRefs !== undefined && typeof step.resolveRefs !== 'boolean') {
        throw new Error('api.resolveRefs must be a boolean')
      }
      const request =
        step.resolveRefs && Object.hasOwn(step, 'body')
          ? { ...step, body: apiBody(step.body, saved) }
          : step
      return readApi(context, request, apiUrl(step, base, saved), timeout)
    }
    case 'database':
      if (typeof databaseReader !== 'function') throw new Error('Leitura de banco não autorizada')
      return databaseReader(step)
    case 'download': {
      if (step.format != null && step.format !== 'text' && step.format !== 'csv')
        throw Error('Unknown download format')
      const started = performance.now()
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout }),
        target().click({ timeout }),
      ])
      const timer = new AbortController()
      const expiry = delay(Math.max(0, timeout - (performance.now() - started)), null, {
        signal: timer.signal,
      }).then(() => {
        throw new Error('CSV download timed out')
      })
      let file
      try {
        file = await Promise.race([download.path(), expiry])
      } finally {
        timer.abort()
      }
      if ((await stat(file)).size > responseLimit) throw new Error('CSV download exceeds 256 KiB')
      const bytes = await readFile(file)
      const artifact = join(directory, `download-${index}.csv`)
      await writeFile(artifact, bytes)
      const text = bytes.toString('utf8')
      if (step.format === 'text') return { text, artifact }
      return { rows: parseCsv(text), artifact }
    }
    default:
      throw new Error(`Unsupported action: ${action}`)
  }
}

/** Runs a serializable, declarative experiment against one loopback origin. */
export async function runExperiment({
  url,
  steps = [],
  outDir,
  timeoutMs = 30_000,
  databaseReader,
}: ExperimentOptions = {}): Promise<ExperimentResult> {
  const started = performance.now()
  const observations: ExperimentObservation[] = []
  const artifacts: ExperimentArtifacts = {}
  const logs: ExperimentLog[] = []
  const sessions = new Map<SessionName, BrowserSession>()
  let droppedLogs = 0
  let browser: Browser | undefined
  let requestClient: APIRequest | undefined
  let proxy: Server | undefined
  let proxyAddress: string | undefined
  let active: BrowserSession | undefined
  let base: URL | undefined
  let directory: string | undefined
  let stage: ExperimentStage = { step: 0, action: 'setup' }
  let stageStarted = started
  let status: ExperimentResult['status'] = 'passed'
  let error: ExperimentResult['error']
  let finalSnapshot: ExperimentResult['finalSnapshot']
  let unsettledNetwork: ExperimentResult['unsettledNetwork']

  const log = (type: string, message: unknown) => {
    if (logs.length < logLimit)
      logs.push({ type, message: stripVTControlCharacters(String(message)).slice(0, 600) })
    else droppedLogs++
  }
  const remaining = () => {
    const milliseconds = Math.ceil(timeoutMs - (performance.now() - started))
    if (milliseconds < 1) throw new Error('Experiment time budget exhausted')
    return milliseconds
  }

  async function openSession(name: SessionName, config: ExperimentStep = {}) {
    if (!base || !browser || !requestClient || !proxyAddress)
      throw new Error('Browser setup incomplete')
    const origin = base
    const http = requestClient
    const proxyServer = proxyAddress
    const viewport =
      config.width !== undefined || config.height !== undefined
        ? viewportSize({ width: config.width, height: config.height })
        : undefined
    const timezoneId =
      config.timezoneId === undefined ? undefined : requiredString(config.timezoneId, 'timezoneId')
    const time = config.time === undefined ? undefined : clockTime(config.time)
    const sessionLog = (type: string, message: unknown) =>
      log(type, name === 'primary' ? message : `[${name}] ${message}`)
    const network = createNetworkControls({
      resolveUrl: (url) => localUrl(url, origin),
      remaining,
      log: sessionLog,
      canRedirect: (response, url) => allowsResponseRedirect(response, url, origin, sessionLog),
      // Response cookies must reach Chromium through the delayed route, not through the fetching client.
      openRequestClient: () =>
        http.newContext({
          proxy: { server: `http://${proxyServer}` },
          ignoreHTTPSErrors: true,
        }),
    })
    const session: BrowserSession = { name, network }
    active = session
    sessions.set(name, session)
    session.context = await browser.newContext({
      acceptDownloads: true,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true,
      ...(timezoneId === undefined ? {} : { timezoneId }),
      ...(viewport === undefined ? {} : { viewport }),
    })
    await installNetworkPolicy(session.context, origin, sessionLog, network)
    await session.context.tracing.start({ screenshots: true, snapshots: true })
    session.traceStarted = true
    const page = await session.context.newPage()
    session.page = page
    page.on('console', (message) => sessionLog(`console-${message.type()}`, message.text()))
    page.on('pageerror', (error) => sessionLog('page-error', error.message))
    if (time) await page.clock.setFixedTime(time)
    await page.goto(origin.href, {
      waitUntil: 'domcontentloaded',
      timeout: Math.min(remaining(), 4500),
    })
  }

  try {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000)
      throw new Error('timeoutMs must be between 1 and 120000')
    if (!Array.isArray(steps) || steps.length > 100)
      throw new Error('steps must be an array with at most 100 entries')
    base = localUrl(url)
    const localLookup = await lookupLoopback(base)
    directory = outDir ? resolve(outDir) : await mkdtemp(join(tmpdir(), 'qa-experiment-'))
    await mkdir(directory, { recursive: true })
    const { chromium, request } = await import('playwright')
    requestClient = request
    proxy = await originProxy(base, localLookup, log)
    const address = proxy.address()
    if (!address || typeof address === 'string')
      throw new Error('Loopback proxy did not expose a port')
    proxyAddress = `127.0.0.1:${address.port}`
    browser = await chromium.launch({
      headless: true,
      timeout: remaining(),
      args: [
        `--proxy-server=${proxyAddress}`,
        '--proxy-bypass-list=<-loopback>',
        '--disable-quic',
        '--dns-prefetch-disable',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    const first = steps[0]
    const explicitPrimary =
      isRecord(first) && first.action === 'session' && first.name === 'primary'
    if (!explicitPrimary) {
      stage = { step: 0, action: 'open' }
      stageStarted = performance.now()
      await withinTime(openSession('primary'), Math.min(remaining(), 4500))
    }

    const saved = new Map<string, unknown>()
    for (const [offset, input] of steps.entries()) {
      const step: ExperimentStep = isRecord(input) ? input : {}
      const index = offset + 1
      const action = typeof step.action === 'string' ? step.action : '(missing)'
      const name = action === 'session' ? step.name : active?.name
      stage = { step: index, action }
      if (action === 'session' || sessions.size > 1)
        stage.session = isSessionName(name) ? name : undefined
      stageStarted = performance.now()
      const saveAs = step.saveAs === undefined ? undefined : requiredString(step.saveAs, 'saveAs')
      if (saveAs !== undefined) {
        if (saved.has(saveAs)) throw new Error(`Observation already saved: ${saveAs}`)
        const observesChange = action === 'wait' && Object.hasOwn(step, 'changedFrom')
        if (!valueActions.has(action) && !observesChange)
          throw new Error('This action produces no value to save')
      }
      const timeout = Math.min(remaining(), 4500)
      let value: unknown
      if (action === 'session') {
        if (!isSessionName(name)) throw new Error('session.name must be primary or secondary')
        if (sessions.has(name)) {
          if (sessionOptions.some((option) => Object.hasOwn(step, option))) {
            throw new Error('Session options are only available when opening a session')
          }
          active = sessions.get(name)
        } else {
          await withinTime(openSession(name, step), timeout)
        }
      } else {
        if (!active?.page || !active.context) throw new Error('No browser session is open')
        const { page, context, network } = active
        value = await withinTime(
          runStep(step, {
            page,
            context,
            network,
            base,
            saved,
            directory,
            index,
            timeout,
            databaseReader,
          }),
          timeout,
        )
      }
      if (saveAs !== undefined) saved.set(saveAs, value)
      observations.push({
        ...stage,
        durationMs: Math.round(performance.now() - stageStarted),
        value,
        saveAs,
      })
      if (!active?.page) throw new Error('No browser session is open')
      localUrl(active.page.url(), base)
    }
    stage = { step: steps.length + 1, action: 'final-snapshot' }
    if (!active?.page) throw new Error('No browser session is open')
    if (sessions.size > 1) stage.session = active.name
    stageStarted = performance.now()
    for (const { network } of sessions.values()) network.verifyCompleted()
    const timeout = Math.min(remaining(), 4500)
    finalSnapshot = await withinTime(snapshot(active.page, base, timeout), timeout)
  } catch (cause) {
    status = cause instanceof AssertionFailure ? 'failed' : 'error'
    if (status === 'failed') {
      for (const [session, { network }] of sessions) {
        try {
          network.verifyCompleted()
        } catch (pending) {
          unsettledNetwork ??= []
          unsettledNetwork.push({ session, message: errorMessage(pending) })
        }
      }
    }
    error = {
      ...stage,
      durationMs: Math.round(performance.now() - stageStarted),
      message: stripVTControlCharacters(errorMessage(cause)).slice(0, 2000),
      ...(cause instanceof AssertionFailure ? cause.details : {}),
    }
  } finally {
    const evidence = async (name: string, create: () => Promise<void>) => {
      try {
        await create()
      } catch (cause) {
        log('evidence-error', `${name}: ${errorMessage(cause)}`)
      }
    }
    for (const { network } of sessions.values()) network.dispose()
    const finalPage = active?.page
    const evidenceOrigin = base
    const evidenceDirectory = directory
    if (finalPage && evidenceOrigin && evidenceDirectory && !finalPage.isClosed()) {
      if (!finalSnapshot)
        await evidence('final-snapshot', async () => {
          finalSnapshot = await withinTime(snapshot(finalPage, evidenceOrigin, 1000), 1000)
        })
      await evidence('screenshot', async () => {
        const path = join(evidenceDirectory, 'screenshot.png')
        await finalPage.screenshot({ path, timeout: 2000 })
        artifacts.screenshot = path
      })
    }
    const traces: Partial<Record<SessionName, string>> = {}
    for (const { name, context, traceStarted } of sessions.values()) {
      if (!traceStarted || !context || !evidenceDirectory) continue
      await evidence(`trace-${name}`, async () => {
        const path = join(
          evidenceDirectory,
          name === 'primary' ? 'trace.zip' : 'trace-secondary.zip',
        )
        await context.tracing.stop({ path })
        traces[name] = path
      })
    }
    const trace = active ? traces[active.name] : undefined
    if (trace) artifacts.trace = trace
    if (sessions.size > 1) artifacts.traces = traces
    const engine = browser
    if (engine) await evidence('browser-close', () => engine.close())
    if (proxy) proxy.close()
    if (evidenceDirectory)
      await evidence('log', async () => {
        const path = join(evidenceDirectory, 'log.json')
        await writeFile(path, JSON.stringify({ logs, droppedLogs }, null, 2), 'utf8')
        artifacts.log = path
      })
  }

  return {
    status,
    observations,
    finalSnapshot,
    error,
    unsettledNetwork,
    artifacts,
    logs,
    droppedLogs,
    durationMs: Math.round(performance.now() - started),
  }
}
