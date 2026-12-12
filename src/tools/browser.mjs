import { lookup } from 'node:dns/promises'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { createServer, request as requestHttp } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util'

const responseLimit = 256 * 1024
const snapshotLimit = 12_000
const logLimit = 80
const redirectStatuses = new Set([301, 302, 303, 307, 308])
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const valueActions = new Set(['api', 'assert', 'download', 'select', 'snapshot', 'text', 'cells', 'controls'])

class AssertionFailure extends Error {
  constructor(operator, actual, expected) {
    super(`Assertion ${operator} did not match`)
    this.details = { operator, actual, expected }
  }
}

function localUrl(input, base) {
  if (typeof input !== 'string' || input.length === 0) {
    throw new Error('URL must be a non-empty string')
  }

  const url = new URL(input, base)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !loopbackHosts.has(url.hostname) ||
    url.username ||
    url.password ||
    (base && url.origin !== base.origin)
  ) {
    throw new Error('Only HTTP(S) URLs on the initial loopback origin are allowed')
  }
  return url
}

async function lookupLoopback({ hostname }) {
  if (hostname !== 'localhost') return undefined
  const addresses = await lookup(hostname, { all: true })
  if (!addresses.length || addresses.some(({ address }) => !['127.0.0.1', '::1'].includes(address))) {
    throw new Error('localhost must resolve exclusively to loopback')
  }
  return (_hostname, options, done) => {
    if (options.all) done(null, addresses)
    else done(null, addresses[0].address, addresses[0].family)
  }
}

function requiredString(value, field) {
  if (typeof value !== 'string' || !value.length) throw new Error(`${field} must be a non-empty string`)
  return value
}

function locatorFor(page, target) {
  if (typeof target === 'string') return page.locator(`css=${requiredString(target, 'target')}`)
  if (target?.css !== undefined) return page.locator(`css=${requiredString(target.css, 'target.css')}`)
  if (target?.testId !== undefined) return page.getByTestId(requiredString(target.testId, 'target.testId'))

  const exact = target?.exact ?? true
  if (typeof exact !== 'boolean') throw new Error('target.exact must be a boolean')
  if (target?.role !== undefined) {
    const name = target.name === undefined ? undefined : requiredString(target.name, 'target.name')
    return page.getByRole(requiredString(target.role, 'target.role'), { name, exact })
  }
  if (target?.label !== undefined)
    return page.getByLabel(requiredString(target.label, 'target.label'), { exact })
  if (target?.text !== undefined) return page.getByText(requiredString(target.text, 'target.text'), { exact })
  throw new Error('A CSS, role, label, text, or testId target is required')
}

async function snapshot(page, base, timeout) {
  const url = localUrl(page.url(), base).href
  const aria = await page.locator('body').ariaSnapshot({ timeout })
  return {
    url,
    title: await page.title(),
    aria: aria.slice(0, snapshotLimit),
    truncated: aria.length > snapshotLimit,
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  }
  return value
}

function sameMultiset(actual, expected) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) throw new Error('sameMultiset requires two arrays')
  if (actual.length !== expected.length) return false
  const counts = new Map()
  for (const value of actual) {
    const key = JSON.stringify(canonical(value))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  for (const value of expected) {
    const key = JSON.stringify(canonical(value))
    const count = counts.get(key) ?? 0
    if (!count) return false
    counts.set(key, count - 1)
  }
  return true
}

const comparators = new Map(
  Object.entries({
    equals: isDeepStrictEqual,
    notEquals: (actual, expected) => !isDeepStrictEqual(actual, expected),
    sameMultiset,
    contains: (actual, expected) => {
      if (Array.isArray(actual)) return actual.some((item) => isDeepStrictEqual(item, expected))
      if (typeof actual === 'string' && typeof expected === 'string') return actual.includes(expected)
      throw new Error('contains requires an array or two strings')
    },
    greaterThan: (actual, expected) => compareNumbers(actual, expected, (a, b) => a > b),
    lessThan: (actual, expected) => compareNumbers(actual, expected, (a, b) => a < b),
  }),
)

function compareNumbers(actual, expected, predicate) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected))
    throw new Error('Numeric comparisons require finite numbers')
  return predicate(actual, expected)
}

function savedValue(operand, saved) {
  if (
    !operand ||
    typeof operand !== 'object' ||
    !Object.hasOwn(operand, 'ref') ||
    Object.keys(operand).some((key) => !['ref', 'path', 'column', 'aggregate'].includes(key))
  )
    return operand

  const { ref, path = [] } = operand
  if (!saved.has(ref)) throw new Error(`Unknown observation reference: ${ref}`)
  if (!Array.isArray(path)) throw new Error('Reference path must be an array')
  let value = saved.get(ref)
  for (const key of path) {
    if (
      (!Number.isInteger(key) && typeof key !== 'string') ||
      value === null ||
      typeof value !== 'object' ||
      !Object.hasOwn(value, key)
    ) {
      throw new Error(`Observation path does not exist: ${ref}`)
    }
    value = value[key]
  }
  if (Object.hasOwn(operand, 'column')) {
    const key = operand.column
    if (!Array.isArray(value) || !(typeof key === 'string' || Number.isSafeInteger(key)))
      throw Error('column requires an array and a field or index')
    value = value.map(row => {
      if (!row || typeof row !== 'object' || !Object.hasOwn(row,key)) throw Error('Missing column')
      return row[key]
    })
  }
  if (Object.hasOwn(operand,'aggregate')) {
    if (!Array.isArray(value)) throw Error('aggregate requires an array')
    if (operand.aggregate === 'count') return value.length
    if (operand.aggregate !== 'sum' || !value.every(Number.isSafeInteger))
      throw Error('Expected count or sum of safe integers')
    const sum = value.reduce((acc,n)=>acc+BigInt(n),0n)
    if (!Number.isSafeInteger(Number(sum))) throw Error('Sum out of range')
    return Number(sum)
  }
  return value
}

async function locatorValue(locator, property, timeout) {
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

function parseCsv(source) {
  const csv = source.replace(/^\uFEFF/, '')
  if (!csv) return []
  const rows = []
  let row = []
  let field = ''
  let quoting = false
  let closed = false

  for (let index = 0; index < csv.length; index++) {
    const char = csv[index]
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

async function readApi(context, step, url, timeout) {
  const method = step.method ?? 'GET'
  const format = step.format ?? 'json'
  if (!['csv','json','text'].includes(format)) throw Error('Unknown API format')
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
    throw new Error('Unsupported HTTP method')
  if (['GET', 'HEAD'].includes(method) && Object.hasOwn(step, 'body'))
    throw new Error(`${method} cannot include a body`)

  const response = await context.request.fetch(url.href, {
    method,
    data: JSON.stringify(step.body),
    timeout,
    maxRedirects: 0,
    headers: { Accept: format==='text'?'*/*':format==='csv'?'text/csv':'application/json', 'Content-Type': 'application/json' },
  })
  try {
    const content = await response.body()
    if (content.length > responseLimit) throw new Error('API response exceeds 256 KiB')
    const text = content.toString('utf8')
    if (format === 'text') return { status: response.status(), body: text }
    return { status: response.status(), body: !content.length ? null : format==='csv'?parseCsv(text):JSON.parse(text) }
  } finally {
    await response.dispose()
  }
}

async function runStep(step, { page, context, base, saved, directory, index, timeout }) {
  const action = requiredString(step?.action, 'action')
  const target = () => locatorFor(page, step.target)
  switch (action) {
    case 'snapshot':
      return snapshot(page, base, timeout)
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
      const values = Array.isArray(step.value) ? step.value : [step.value]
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
      if (step.target !== undefined) {
        await target().waitFor({ timeout, state: step.state ?? 'visible' })
        return
      }
      if (!Number.isInteger(step.ms) || step.ms < 0 || step.ms >= timeout || step.ms > 4000) {
        throw new Error('wait.ms must be within the remaining budget and between 0 and 4000')
      }
      await delay(step.ms)
      return
    }
    case 'text':
      return locatorValue(target(), step.all ? 'texts' : 'text', timeout)
    case 'controls': {
      const container = step.target ? target() : page.locator('body')
      return container.evaluate(root => {
        const cssFor = el => {
          const path = []
          for (let node = el; node; node = node.parentElement) {
            if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) {
              path.unshift('#' + CSS.escape(node.id))
              break
            }
            const index = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1
            path.unshift(node.localName + ':nth-child(' + index + ')')
          }
          return path.join('>')
        }
        const visible = [...root.querySelectorAll('input:not([type=hidden]),textarea,select,button')]
          .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility==='visible')
        const controls = visible.slice(0,32).map(el => ({
          type: el.type, disabled: el.disabled,
          label: (el.getAttribute('aria-label') || el.labels?.[0]?.innerText || (el.tagName==='BUTTON'?el.innerText:el.placeholder) || '').trim().slice(0,100),
          css: cssFor(el).slice(0,500)
        }))
        return { count: visible.length, controls }
      }, undefined, { timeout })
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
      const compare = comparators.get(step.operator)
      if (!compare) throw new Error(`Unknown assertion operator: ${step.operator}`)
      if (!Object.hasOwn(step, 'actual') || !Object.hasOwn(step, 'expected'))
        throw new Error('assert requires actual and expected')
      const operand = step.actual
      const actual =
        operand &&
        typeof operand === 'object' &&
        Object.hasOwn(operand, 'target') &&
        Object.keys(operand).every((key) => ['target', 'property'].includes(key))
          ? await locatorValue(locatorFor(page, operand.target), operand.property ?? 'text', timeout)
          : savedValue(operand, saved)
      const expected = savedValue(step.expected, saved)
      if (!compare(actual, expected)) throw new AssertionFailure(step.operator, actual, expected)
      return { operator: step.operator, actual, expected }
    }
    case 'api':
      return readApi(context, step, localUrl(step.url, base), timeout)
    case 'download': {
      if (!['text','csv'].includes(step.format ?? 'csv')) throw Error('Unknown download format')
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

function logLocation(url) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`.slice(0, 400)
  } catch {
    return '(invalid URL)'
  }
}

async function originProxy(base, localLookup, log) {
  const hostname = base.hostname.replace(/^\[|\]$/g, '')
  const server = createServer((incoming, outgoing) => {
    let url
    try {
      url = localUrl(new URL(incoming.url).href, base)
      if (url.protocol !== 'http:') throw new Error('Expected HTTP proxy request')
    } catch {
      log('blocked-request', logLocation(incoming.url))
      outgoing.destroy()
      return
    }
    const headers = { ...incoming.headers, host: base.host }
    delete headers['proxy-authorization']
    delete headers['proxy-connection']
    const upstream = requestHttp(
      {
        hostname,
        lookup: localLookup,
        port: base.port || 80,
        method: incoming.method,
        agent: false,
        path: `${url.pathname}${url.search}`,
        headers,
      },
      (response) => {
        if (redirectStatuses.has(response.statusCode) && response.headers.location) {
          try {
            localUrl(response.headers.location, url)
          } catch {
            log('blocked-redirect', logLocation(url.href))
            outgoing.destroy()
            response.destroy()
            return
          }
        }
        outgoing.writeHead(response.statusCode, response.headers)
        response.on('error', () => outgoing.destroy())
        response.pipe(outgoing)
      },
    )
    upstream.on('error', (error) => {
      log('request-error', `${logLocation(url.href)} ${error.message}`)
      outgoing.destroy()
    })
    outgoing.on('close', () => upstream.destroy())
    incoming.pipe(upstream)
  })

  const port = Number(base.port || 443)
  server.on('connect', (request, downstream, head) => {
    if (base.protocol !== 'https:' || request.url !== `${base.hostname}:${port}`) {
      log('blocked-request', request.url)
      downstream.destroy()
      return
    }
    const upstream = connect({ host: hostname, port, lookup: localLookup }, () => {
      downstream.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) upstream.write(head)
      downstream.pipe(upstream).pipe(downstream)
    })
    upstream.on('error', () => downstream.destroy())
    downstream.on('error', () => upstream.destroy())
    downstream.on('close', () => upstream.destroy())
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server
}

async function installNetworkPolicy(context, base, log) {
  await context.routeWebSocket('**/*', async (socket) => {
    log('blocked-websocket', logLocation(socket.url()))
    await socket.close({ code: 1008 })
  })
  await context.route('**/*', async (route) => {
    const input = route.request().url()
    try {
      localUrl(input, base)
    } catch {
      log('blocked-request', logLocation(input))
      await route.abort('blockedbyclient')
      return
    }
    await route.continue()
  })
}

/** Runs a serializable, declarative experiment against one loopback origin. */
export async function runExperiment({ url, steps = [], outDir, timeoutMs = 30_000 } = {}) {
  const started = performance.now()
  const observations = []
  const artifacts = {}
  const logs = []
  let droppedLogs = 0
  let browser
  let context
  let traceStarted = false
  let proxy
  let page
  let base
  let directory
  let stage = { step: 0, action: 'setup' }
  let stageStarted = started
  let status = 'passed'
  let error
  let finalSnapshot

  const log = (type, message) => {
    if (logs.length < logLimit)
      logs.push({ type, message: stripVTControlCharacters(String(message)).slice(0, 600) })
    else droppedLogs++
  }
  const remaining = () => {
    const milliseconds = Math.ceil(timeoutMs - (performance.now() - started))
    if (milliseconds < 1) throw new Error('Experiment time budget exhausted')
    return milliseconds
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
    const { chromium } = await import('playwright')
    proxy = await originProxy(base, localLookup, log)
    browser = await chromium.launch({
      headless: true,
      timeout: remaining(),
      args: [
        `--proxy-server=127.0.0.1:${proxy.address().port}`,
        '--proxy-bypass-list=<-loopback>',
        '--disable-quic',
        '--dns-prefetch-disable',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    context = await browser.newContext({
      acceptDownloads: true,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true,
    })
    await installNetworkPolicy(context, base, log)
    await context.tracing.start({ screenshots: true, snapshots: true })
    traceStarted = true
    page = await context.newPage()
    page.on('console', (message) => log(`console-${message.type()}`, message.text()))
    page.on('pageerror', (error) => log('page-error', error.message))
    stage = { step: 0, action: 'open' }
    stageStarted = performance.now()
    await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: Math.min(remaining(), 4500) })

    const saved = new Map()
    for (const [offset, step] of steps.entries()) {
      const index = offset + 1
      stage = { step: index, action: step?.action ?? '(missing)' }
      stageStarted = performance.now()
      if (step?.saveAs !== undefined) {
        requiredString(step.saveAs, 'saveAs')
        if (saved.has(step.saveAs)) throw new Error(`Observation already saved: ${step.saveAs}`)
        if (!valueActions.has(step.action)) throw new Error('This action produces no value to save')
      }
      const timeout = Math.min(remaining(), 4500)
      const value = await runStep(step, { page, context, base, saved, directory, index, timeout })
      if (step.saveAs !== undefined) saved.set(step.saveAs, value)
      observations.push({
        ...stage,
        durationMs: Math.round(performance.now() - stageStarted),
        value,
        saveAs: step.saveAs,
      })
      localUrl(page.url(), base)
    }
    stage = { step: steps.length + 1, action: 'final-snapshot' }
    stageStarted = performance.now()
    finalSnapshot = await snapshot(page, base, Math.min(remaining(), 4500))
  } catch (cause) {
    status = cause instanceof AssertionFailure ? 'failed' : 'error'
    error = {
      ...stage,
      durationMs: Math.round(performance.now() - stageStarted),
      message: stripVTControlCharacters(String(cause.message)).slice(0, 2000),
      ...cause.details,
    }
  } finally {
    const evidence = async (name, create) => {
      try {
        await create()
      } catch (cause) {
        log('evidence-error', `${name}: ${cause.message}`)
      }
    }
    if (page && !page.isClosed()) {
      if (!finalSnapshot)
        await evidence('final-snapshot', async () => {
          finalSnapshot = await snapshot(page, base, 1000)
        })
      await evidence('screenshot', async () => {
        const path = join(directory, 'screenshot.png')
        await page.screenshot({ path, timeout: 2000 })
        artifacts.screenshot = path
      })
    }
    if (traceStarted)
      await evidence('trace', async () => {
        const path = join(directory, 'trace.zip')
        await context.tracing.stop({ path })
        artifacts.trace = path
      })
    if (browser) await evidence('browser-close', () => browser.close())
    if (proxy) proxy.close()
    if (directory)
      await evidence('log', async () => {
        const path = join(directory, 'log.json')
        await writeFile(path, JSON.stringify({ logs, droppedLogs }, null, 2), 'utf8')
        artifacts.log = path
      })
  }

  return {
    status,
    observations,
    finalSnapshot,
    error,
    artifacts,
    logs,
    droppedLogs,
    durationMs: Math.round(performance.now() - started),
  }
}
