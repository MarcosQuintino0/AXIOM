import { lookup } from 'node:dns/promises'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { createServer, request as requestHttp } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util'
import { createNetworkControls } from './network-controls.mjs'

const responseLimit = 256 * 1024
const snapshotLimit = 12_000
const logLimit = 80
const redirectStatuses = new Set([301, 302, 303, 307, 308])
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const valueActions = new Set([
  'formAudit',
  'api', 'assert', 'database', 'download', 'select', 'snapshot', 'text', 'cells', 'controls', 'geometry', 'networkWait', 'inspect',
])
const sessionNames = new Set(['primary', 'secondary'])
const sessionOptions = ['timezoneId', 'time', 'width', 'height']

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

function viewportSize({ width, height }) {
  if ([width, height].some((value) => !Number.isInteger(value) || value < 1 || value > 4096)) {
    throw new Error('Viewport width and height must be integers between 1 and 4096')
  }
  return { width, height }
}

function clockTime(time) {
  if (
    typeof time !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(time) ||
    !Number.isFinite(Date.parse(time))
  ) {
    throw new Error('time must be an ISO 8601 date-time with Z or a numeric UTC offset')
  }
  return new Date(time)
}

async function withinTime(operation, timeout) {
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

// Diagnostic only. A timeout can hide a check of an earlier HTTP response.
export function interruptedChecks(plan,result) {
  const stop=result.error?.step
  if(result.status!=='error'||!Number.isInteger(stop)||stop<1||result.unsettledNetwork?.length||
     plan.steps[stop-1]?.action!==result.error.action)return []
  const requests=new Map()
  for(const o of result.observations??[]){
    const step=plan.steps[o.step-1]
    if(o.step>=stop||!o.saveAs||o.action!=='api'||step?.action!=='api'||step.saveAs!==o.saveAs||
      !Number.isInteger(o.value?.status))continue
    if(requests.has(o.saveAs))return []
    requests.set(o.saveAs,o)
  }
  const hints=[]
  for(let i=stop;i<plan.steps.length;i++){
    const item=plan.steps[i]
    if(item?.saveAs)requests.delete(item.saveAs)
    if(item?.action!=='assert'||item.operator!=='equals'||Object.hasOwn(item,'eventuallyMs')||
       !savedReference(item.actual)||Object.hasOwn(item.actual,'column')||Object.hasOwn(item.actual,'aggregate')||
       !Number.isInteger(item.expected)||!isDeepStrictEqual(item.actual?.path,['status']))continue
    const o=requests.get(item.actual.ref)
    if(o&&o.value.status!==item.expected)hints.push({step:i+1,source:o.step,actual:o.value.status,expected:item.expected})
  }
  return hints
}

// Re-evaluate only pure comparisons of previously captured observations. A
// skipped click, live locator or new request must never be simulated here.
export function inspectPending(plan,result) {
  if(result.status!=='failed'||result.error?.action!=='assert'||result.unsettledNetwork?.length)return []
  const saved=new Map()
  for(const o of result.observations??[]){
    const original=plan.steps[o.step-1]
    if(o.step>=result.error.step||!o.saveAs||original?.saveAs!==o.saveAs||o.action!==original.action||
      o.action==='assert'||o.value===undefined)continue
    if(saved.has(o.saveAs))return []
    saved.set(o.saveAs,o.value)
  }
  const rows=[]
  for(let i=result.error.step;i<plan.steps.length;i++){
    const item=plan.steps[i]
    if(item.action!=='assert')break
    const compare=comparators.get(item.operator)
    if(!compare||!Object.hasOwn(item,'actual')||!Object.hasOwn(item,'expected')||
      Object.hasOwn(item,'eventuallyMs')||liveReference(item.actual)||item.saveAs)continue
    try{
      const actual=savedValue(item.actual,saved),expected=savedValue(item.expected,saved)
      if(actual===item.actual&&expected===item.expected)continue
      rows.push({step:i+1,operator:item.operator,pass:compare(actual,expected),
        refs:[item.actual,item.expected].filter(x=>savedReference(x)&&saved.has(x.ref)).map(x=>x.ref)})
    }catch{ /* Missing or non-comparable data must stay pending. */ }
  }
  return rows
}

function compareNumbers(actual, expected, predicate) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected))
    throw new Error('Numeric comparisons require finite numbers')
  return predicate(actual, expected)
}

function liveReference(operand) {
  return operand && typeof operand === 'object' && Object.hasOwn(operand, 'target') &&
    Object.keys(operand).every(key => ['target', 'property'].includes(key))
}

function savedReference(operand) {
  return operand && typeof operand === 'object' && Object.hasOwn(operand, 'ref') &&
    Object.keys(operand).every(key => ['ref', 'path', 'column', 'aggregate'].includes(key))
}

function savedValue(operand, saved) {
  if (!savedReference(operand)) return operand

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

function apiBody(value, saved) {
  const resolved = savedValue(value, saved)
  if (resolved !== value) return resolved
  if (Array.isArray(value)) return value.map((item) => apiBody(item, saved))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, apiBody(item, saved)]))
  }
  return value
}

function apiUrl(step, base, saved) {
  const url = localUrl(step.url, base)
  if (step.pathSegments !== undefined) {
    if (!Array.isArray(step.pathSegments) || !step.pathSegments.length) {
      throw new Error('api.pathSegments must be a non-empty array')
    }
    const segments = step.pathSegments.map((operand) => {
      const value = savedValue(operand, saved)
      if (!(typeof value === 'string' || Number.isSafeInteger(value)) || ['', '.', '..'].includes(value)) {
        throw new Error('API path segments must be non-empty strings or safe integers and cannot be . or ..')
      }
      return encodeURIComponent(value)
    })
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${segments.join('/')}`
  }
  if (step.query !== undefined) {
    if (!step.query || typeof step.query !== 'object' || Array.isArray(step.query)) {
      throw new Error('api.query must be an object')
    }
    for (const [key, operand] of Object.entries(step.query)) {
      const value = savedValue(operand, saved)
      if (!['string', 'boolean'].includes(typeof value) && !Number.isFinite(value)) {
        throw new Error('API query values must be strings, booleans, or finite numbers')
      }
      url.searchParams.set(key, value)
    }
  }
  return localUrl(url.href, base)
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

async function readGeometry(locator, timeout) {
  return locator.evaluate((node) => {
    const { x, y, width, height, left, right, top, bottom } = node.getBoundingClientRect()
    const { clientWidth, clientHeight, scrollWidth, scrollHeight } = node
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }
    const outside = {
      x: left < 0 || right > viewport.width,
      y: top < 0 || bottom > viewport.height,
    }
    const clipped = { x: false, y: false }
    const clips = (overflow) => ['hidden', 'clip', 'auto', 'scroll'].includes(overflow)
    for (let parent = node.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (style.display === 'contents' || style.display === 'inline') continue
      const bounds = parent.getBoundingClientRect()
      const parentLeft = bounds.left + parent.clientLeft
      const parentTop = bounds.top + parent.clientTop
      clipped.x ||= clips(style.overflowX) && (left < parentLeft || right > parentLeft + parent.clientWidth)
      clipped.y ||= clips(style.overflowY) && (top < parentTop || bottom > parentTop + parent.clientHeight)
    }
    return {
      viewport,
      rect: { x, y, width, height },
      client: { width: clientWidth, height: clientHeight },
      scroll: { width: scrollWidth, height: scrollHeight },
      overflow: { x: Math.max(0, scrollWidth - clientWidth), y: Math.max(0, scrollHeight - clientHeight) },
      outside,
      clipped,
    }
  }, undefined, { timeout })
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

async function runStep(step, { page, context, network, base, saved, directory, index, timeout, databaseReader }) {
  const action = requiredString(step?.action, 'action')
  const target = () => locatorFor(page, step.target)
  switch (action) {
    case 'snapshot':
      return snapshot(page, base, timeout)
    case 'clock':
      await page.clock.setFixedTime(clockTime(step.time))
      return
    case 'viewport':
      await page.setViewportSize(viewportSize(step))
      return
    case 'offline':
      if (typeof step.enabled !== 'boolean') throw new Error('offline.enabled must be a boolean')
      await context.setOffline(step.enabled)
      network.setOffline(step.enabled)
      return
    case 'formAudit': {
      const {formAudit}=await import('./form-audit.mjs')
      return formAudit(step.target?target():page.locator('body'),timeout)
    }
    case 'inspect': {
      const {inspect}=await import('./inspect.mjs')
      return inspect(target(),timeout)
    }
    case 'geometry':
      return readGeometry(step.target === undefined ? page.locator('html') : target(), timeout)
    case 'network':
      network.arm(step)
      return
    case 'networkWait':
      return network.wait(step, timeout)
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
      if (Object.hasOwn(step, 'changedFrom')) {
        const previous = savedValue(step.changedFrom, saved)
        if (typeof previous !== 'string' || !step.target || step.ms !== undefined || step.state !== undefined)
          throw new Error('wait.changedFrom requires prior text and a unique target, without ms or state')
        const field = target()
        const end = performance.now() + timeout
        while (performance.now() < end) {
          await field.waitFor({ state:'visible', timeout:Math.max(1, end - performance.now()) })
          const value = await locatorValue(field, 'text', Math.max(1, end - performance.now()))
          if (value && value !== previous.trim()) return value
          await delay(40)
        }
        throw new Error('Text transition not observed within the remaining budget')
      }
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
      const live = liveReference(operand)
      const expected = savedValue(step.expected, saved)
      if (Object.hasOwn(step,'eventuallyMs')) {
        const window = step.eventuallyMs
        if (!live || !Number.isInteger(window) || window < 200 || window > 3500)
          throw new Error('eventuallyMs requires a live target and 200 to 3500 ms')
        if (timeout <= window + 50) throw new Error('Insufficient budget for observation window')
        // Only read the DOM again. Never repeat an interaction or API request.
        const field = locatorFor(page,operand.target)
        const end = performance.now() + window
        let since, previous, samples = 0
        while (true) {
          // The last poll starts at the deadline. Reserve the 50 ms already
          // budgeted above for its DOM round trip, including timer jitter.
          const actual = await locatorValue(field, operand.property ?? 'text', Math.max(1,end+50-performance.now()))
          const now = performance.now()
          if (!samples || !isDeepStrictEqual(actual,previous)) since = now
          previous = actual
          samples++
          const stable = now - since >= 100
          const matches = compare(actual,expected)
          if (stable && matches) return {operator:step.operator,actual,expected,samples}
          if (now >= end) {
            if (!stable) throw new Error('Unstable observation at the end of the assertion window')
            throw new AssertionFailure(step.operator,actual,expected)
          }
          await delay(Math.min(45,Math.ceil(end-now)))
        }
      }
      const actual = live
        ? await locatorValue(locatorFor(page, operand.target), operand.property ?? 'text', timeout)
        : savedValue(operand, saved)
      if (!compare(actual, expected)) throw new AssertionFailure(step.operator, actual, expected)
      return { operator: step.operator, actual, expected }
    }
    case 'api': {
      if (step.resolveRefs !== undefined && typeof step.resolveRefs !== 'boolean') {
        throw new Error('api.resolveRefs must be a boolean')
      }
      const request = step.resolveRefs && Object.hasOwn(step, 'body')
        ? { ...step, body: apiBody(step.body, saved) }
        : step
      return readApi(context, request, apiUrl(step, base, saved), timeout)
    }
    case 'database':
      if (typeof databaseReader !== 'function') throw new Error('Leitura de banco não autorizada')
      return databaseReader(step)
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

  // Playwright's separate HTTP client also uses CONNECT for HTTP origins.
  const port = Number(base.port || (base.protocol === 'https:' ? 443 : 80))
  server.on('connect', (request, downstream, head) => {
    if (request.url !== `${base.hostname}:${port}`) {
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

async function installNetworkPolicy(context, base, log, network) {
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
    if (!(await network.intercept(route))) await route.continue()
  })
}

function allowsResponseRedirect(response, url, base, log) {
  const location = response.headers().location
  if (!redirectStatuses.has(response.status()) || !location) return true
  try {
    localUrl(new URL(location, url).href, base)
    return true
  } catch {
    log('blocked-redirect', logLocation(url.href))
    return false
  }
}

/** Runs a serializable, declarative experiment against one loopback origin. */
export async function runExperiment({ url, steps = [], outDir, timeoutMs = 30_000, databaseReader } = {}) {
  const started = performance.now()
  const observations = []
  const artifacts = {}
  const logs = []
  const sessions = new Map()
  let droppedLogs = 0
  let browser
  let requestClient
  let proxy
  let active
  let base
  let directory
  let stage = { step: 0, action: 'setup' }
  let stageStarted = started
  let status = 'passed'
  let error
  let finalSnapshot
  let unsettledNetwork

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

  async function openSession(name, config = {}) {
    const viewport = config.width !== undefined || config.height !== undefined ? viewportSize(config) : undefined
    const timezoneId = config.timezoneId === undefined ? undefined : requiredString(config.timezoneId, 'timezoneId')
    const time = config.time === undefined ? undefined : clockTime(config.time)
    const sessionLog = (type, message) => log(type, name === 'primary' ? message : `[${name}] ${message}`)
    const network = createNetworkControls({
      resolveUrl: (url) => localUrl(url, base),
      remaining,
      log: sessionLog,
      canRedirect: (response, url) => allowsResponseRedirect(response, url, base, sessionLog),
      // Response cookies must reach Chromium through the delayed route, not through the fetching client.
      openRequestClient: () => requestClient.newContext({
        proxy: { server: `http://127.0.0.1:${proxy.address().port}` },
        ignoreHTTPSErrors: true,
      }),
    })
    const session = { name, network }
    active = session
    sessions.set(name, session)
    session.context = await browser.newContext({
      acceptDownloads: true,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true,
      timezoneId,
      viewport,
    })
    await installNetworkPolicy(session.context, base, sessionLog, network)
    await session.context.tracing.start({ screenshots: true, snapshots: true })
    session.traceStarted = true
    const page = await session.context.newPage()
    session.page = page
    page.on('console', (message) => sessionLog(`console-${message.type()}`, message.text()))
    page.on('pageerror', (error) => sessionLog('page-error', error.message))
    if (time) await page.clock.setFixedTime(time)
    await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: Math.min(remaining(), 4500) })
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
    const explicitPrimary = steps[0]?.action === 'session' && steps[0].name === 'primary'
    if (!explicitPrimary) {
      stage = { step: 0, action: 'open' }
      stageStarted = performance.now()
      await withinTime(openSession('primary'), Math.min(remaining(), 4500))
    }

    const saved = new Map()
    for (const [offset, step] of steps.entries()) {
      const index = offset + 1
      const action = step?.action ?? '(missing)'
      const name = action === 'session' ? step.name : active?.name
      stage = { step: index, action }
      if (action === 'session' || sessions.size > 1) stage.session = name
      stageStarted = performance.now()
      if (step?.saveAs !== undefined) {
        requiredString(step.saveAs, 'saveAs')
        if (saved.has(step.saveAs)) throw new Error(`Observation already saved: ${step.saveAs}`)
        const observesChange = step.action === 'wait' && Object.hasOwn(step, 'changedFrom')
        if (!valueActions.has(step.action) && !observesChange) throw new Error('This action produces no value to save')
      }
      const timeout = Math.min(remaining(), 4500)
      let value
      if (action === 'session') {
        if (!sessionNames.has(name)) throw new Error('session.name must be primary or secondary')
        if (sessions.has(name)) {
          if (sessionOptions.some((option) => Object.hasOwn(step, option))) {
            throw new Error('Session options are only available when opening a session')
          }
          active = sessions.get(name)
        } else {
          await withinTime(openSession(name, step), timeout)
        }
      } else {
        value = await withinTime(
          runStep(step, { ...active, base, saved, directory, index, timeout, databaseReader }),
          timeout,
        )
      }
      if (step.saveAs !== undefined) saved.set(step.saveAs, value)
      observations.push({
        ...stage,
        durationMs: Math.round(performance.now() - stageStarted),
        value,
        saveAs: step.saveAs,
      })
      localUrl(active.page.url(), base)
    }
    stage = { step: steps.length + 1, action: 'final-snapshot' }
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
          unsettledNetwork.push({ session, message: pending.message })
        }
      }
    }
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
    for (const { network } of sessions.values()) network.dispose()
    const finalPage = active?.page
    if (finalPage && !finalPage.isClosed()) {
      if (!finalSnapshot)
        await evidence('final-snapshot', async () => {
          finalSnapshot = await withinTime(snapshot(finalPage, base, 1000), 1000)
        })
      await evidence('screenshot', async () => {
        const path = join(directory, 'screenshot.png')
        await finalPage.screenshot({ path, timeout: 2000 })
        artifacts.screenshot = path
      })
    }
    const traces = {}
    for (const session of sessions.values()) {
      if (!session.traceStarted) continue
      await evidence(`trace-${session.name}`, async () => {
        const path = join(directory, session.name === 'primary' ? 'trace.zip' : 'trace-secondary.zip')
        await session.context.tracing.stop({ path })
        traces[session.name] = path
      })
    }
    if (traces[active?.name]) artifacts.trace = traces[active.name]
    if (sessions.size > 1) artifacts.traces = traces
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
    unsettledNetwork,
    artifacts,
    logs,
    droppedLogs,
    durationMs: Math.round(performance.now() - started),
  }
}
