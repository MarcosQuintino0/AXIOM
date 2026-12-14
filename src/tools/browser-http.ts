import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { BrowserContext } from 'playwright'

import { parseCsv } from './browser-csv.js'
import { locatorFor } from './browser-dom.js'
import { withinTime } from './browser-operation.js'
import { localUrl } from './browser-origin.js'
import type { ExperimentStep, StepContext } from './browser-types.js'
import { isObjectLike, savedValue } from './browser-values.js'

const responseLimit = 256 * 1024
const acceptByFormat = {
  csv: 'text/csv',
  json: 'application/json',
  text: '*/*',
}
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])

function apiBody(value: unknown, saved: ReadonlyMap<string, unknown>): unknown {
  const resolved = savedValue(value, saved)
  if (resolved !== value) return resolved
  if (Array.isArray(value)) return value.map((item) => apiBody(item, saved))
  if (isObjectLike(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, apiBody(item, saved)]),
    )
  }
  return value
}

function pathSegment(value: unknown): string {
  const safeInteger = typeof value === 'number' && Number.isSafeInteger(value)
  const validString = typeof value === 'string' && value !== '' && value !== '.' && value !== '..'
  if (!safeInteger && !validString) {
    throw new Error(
      'API path segments must be non-empty strings or safe integers and cannot be . or ..',
    )
  }
  return encodeURIComponent(String(value))
}

function appendSegments(url: URL, input: unknown, saved: ReadonlyMap<string, unknown>): void {
  if (!Array.isArray(input) || !input.length) {
    throw new Error('api.pathSegments must be a non-empty array')
  }
  const segments = input.map((operand) => pathSegment(savedValue(operand, saved)))
  url.pathname = `${url.pathname.replace(/\/$/, '')}/${segments.join('/')}`
}

function queryValue(value: unknown): string {
  const finiteNumber = typeof value === 'number' && Number.isFinite(value)
  if (typeof value !== 'string' && typeof value !== 'boolean' && !finiteNumber) {
    throw new Error('API query values must be strings, booleans, or finite numbers')
  }
  return String(value)
}

function setQuery(url: URL, input: unknown, saved: ReadonlyMap<string, unknown>): void {
  if (!isObjectLike(input) || Array.isArray(input)) throw new Error('api.query must be an object')
  for (const [key, operand] of Object.entries(input)) {
    url.searchParams.set(key, queryValue(savedValue(operand, saved)))
  }
}

function apiUrl(step: ExperimentStep, base: URL, saved: ReadonlyMap<string, unknown>): URL {
  const url = localUrl(step.url, base)
  if (step.pathSegments !== undefined) appendSegments(url, step.pathSegments, saved)
  if (step.query !== undefined) setQuery(url, step.query, saved)
  return localUrl(url.href, base)
}

function apiResponse(content: Buffer, format: keyof typeof acceptByFormat): unknown {
  if (content.length > responseLimit) throw new Error('API response exceeds 256 KiB')
  const text = content.toString('utf8')
  if (format === 'text') return text
  if (!content.length) return null
  return format === 'csv' ? parseCsv(text) : JSON.parse(text)
}

async function readApi(context: BrowserContext, step: ExperimentStep, url: URL, timeout: number) {
  const method = step.method ?? 'GET'
  const format = step.format ?? 'json'
  if (format !== 'csv' && format !== 'json' && format !== 'text') throw Error('Unknown API format')
  if (typeof method !== 'string' || !methods.has(method)) throw new Error('Unsupported HTTP method')
  if ((method === 'GET' || method === 'HEAD') && Object.hasOwn(step, 'body'))
    throw new Error(`${method} cannot include a body`)

  const data = JSON.stringify(step.body)
  const response = await context.request.fetch(url.href, {
    method,
    ...(data === undefined ? {} : { data }),
    timeout,
    maxRedirects: 0,
    headers: {
      Accept: acceptByFormat[format],
      'Content-Type': 'application/json',
    },
  })
  try {
    const body = apiResponse(await response.body(), format)
    return { status: response.status(), body }
  } finally {
    await response.dispose()
  }
}

/** Sends a request with the current session cookies and a bounded response body. */
export async function requestObservation(
  step: ExperimentStep,
  { context, base, saved, timeout }: StepContext,
) {
  if (step.resolveRefs !== undefined && typeof step.resolveRefs !== 'boolean') {
    throw new Error('api.resolveRefs must be a boolean')
  }
  const request =
    step.resolveRefs && Object.hasOwn(step, 'body')
      ? { ...step, body: apiBody(step.body, saved) }
      : step
  return readApi(context, request, apiUrl(step, base, saved), timeout)
}

/** Captures a download initiated by a target and saves the original bytes as evidence. */
export async function downloadObservation(
  step: ExperimentStep,
  { page, directory, index, timeout }: StepContext,
) {
  if (step.format != null && step.format !== 'text' && step.format !== 'csv')
    throw Error('Unknown download format')
  const started = performance.now()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout }),
    locatorFor(page, step.target).click({ timeout }),
  ])
  const remaining = Math.max(0, timeout - (performance.now() - started))
  const file = await withinTime(download.path(), remaining, 'CSV download timed out')
  if ((await stat(file)).size > responseLimit) throw new Error('CSV download exceeds 256 KiB')
  const bytes = await readFile(file)
  const artifact = join(directory, `download-${index}.csv`)
  await writeFile(artifact, bytes)
  const text = bytes.toString('utf8')
  if (step.format === 'text') return { text, artifact }
  return { rows: parseCsv(text), artifact }
}
