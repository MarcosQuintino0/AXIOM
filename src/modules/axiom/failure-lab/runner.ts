import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'

import { type Browser, chromium, type LaunchOptions, type Locator, type Page } from 'playwright'

import type { Laboratory } from '../missions/model.js'
import { readFields, readText } from './fields.js'
import type { FailureKind, SaleData, ScreenRevision, Step, TestRun, TestSpec } from './model.js'
import { readTruth, Site, siteOrigin } from './site.js'
import { comparison, digestOf, stepText } from './specs.js'

/** Version of the synthetic product. It is the one with the search defect. */
export const labVersion = '4.18.2'
const base = 'A'
/** How long a step waits for its field, in milliseconds, unless the laboratory says otherwise. */
export const usualPatience = 1500

/** Synthetic sales. Each round takes the next one, so a repetition never reuses the data. */
const samples = [
  { cents: 15_000, note: 'Entregar na PORTARIA norte' },
  { cents: 8_990, note: 'Deixar com a Portaria do bloco B' },
  { cents: 23_475, note: 'PORTARIA 2 · avisar antes' },
]

/** Starts a headless browser. Tests give a failing one to rehearse an environment problem. */
export type OpenBrowser = () => Promise<Browser>

/** The browser of Playwright first, then the ones installed on the machine. Nothing downloads. */
export const openBrowser: OpenBrowser = async () => {
  const choices: LaunchOptions[] = [{}, { channel: 'chrome' }, { channel: 'msedge' }]
  for (const choice of choices) {
    const browser = await chromium.launch(choice).catch(() => undefined)
    if (browser) return browser
  }
  throw new Error('Nenhum navegador abriu neste computador.')
}

/** Ends a step for a known reason, with what the test saw. */
class StepFailure extends Error {
  constructor(
    readonly kind: Exclude<FailureKind, ''>,
    readonly observed: string,
  ) {
    super(observed)
  }
}

export interface RunnerPorts {
  laboratory: Laboratory
  /** Keep a screenshot and return its identifier. */
  keep: (mime: string, body: Buffer) => string
  /** How long a step waits for its field, in milliseconds. */
  patience: number
  signal: AbortSignal
}
export interface RunRequest {
  spec: TestSpec
  screen: ScreenRevision
  /** Picks the synthetic sale. A repetition uses another round. */
  round: number
}

/** Serve the synthetic site inside the browser. Any other address is refused. */
async function serveSite(page: Page, site: Site) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== siteOrigin) return route.abort()
    const body = await site.answer({
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      form: new URLSearchParams(request.postData() ?? ''),
    })
    return route.fulfill({
      status: body === undefined ? 404 : 200,
      contentType: 'text/html; charset=utf-8',
      body: body ?? 'Página inexistente',
    })
  })
}

/** Wait for a field. A page without it is a fact about the test, not about the environment. */
async function present(page: Page, field: string, patience: number): Promise<Locator> {
  const found = page.getByTestId(field)
  const limit = Date.now() + patience
  while ((await found.count()) === 0) {
    if (Date.now() > limit)
      throw new StepFailure('missing-field', `O campo "${field}" não existe na tela.`)
    await pause(50)
  }
  return found.first()
}

/** Text of a field. One that must not be read says nothing about the product. */
async function textOf(found: Locator, field: string): Promise<string> {
  const text = await readText(found)
  if (text === undefined)
    throw new StepFailure('environment', `O laboratório não pode ler o campo "${field}".`)
  return text
}

/** The compared field may still change, so the value is read until the time is over. */
async function compare(page: Page, step: Extract<Step, { action: 'expect' }>, patience: number) {
  const { field, expected } = step
  const found = await present(page, field, patience)
  const limit = Date.now() + patience
  let text = await textOf(found, field)
  while (text !== expected && Date.now() <= limit) {
    await pause(50)
    text = await textOf(found, field)
  }
  if (text !== expected) throw new StepFailure('different-value', text)
}

async function perform(page: Page, step: Step, { ports: { patience }, sale }: Prepared) {
  if (step.action === 'open') {
    await page.goto(siteOrigin + (step.screen === 'sale' ? '/vendas/' + sale : '/pedidos'))
    return
  }
  if (step.action === 'expect') return compare(page, step, patience)
  const field = await present(page, step.field, patience)
  if (step.action === 'fill') return field.fill(step.value)
  // Both buttons submit a form, so the next step must read the new page.
  await Promise.all([page.waitForEvent('domcontentloaded'), field.click()])
}

function failureOf(error: unknown): StepFailure {
  if (error instanceof StepFailure) return error
  const reason = error instanceof Error ? error.message.split('\n')[0] : ''
  return new StepFailure('environment', `O navegador parou: ${(reason ?? '').slice(0, 200)}`)
}

interface Prepared {
  request: RunRequest
  ports: RunnerPorts
  site: Site
  sale: string
  data: SaleData | undefined
}

/** Restore the base and create the sale of this round. */
async function prepare(ports: RunnerPorts, request: RunRequest): Promise<Prepared> {
  const { laboratory } = ports
  laboratory.install(base, labVersion)
  const site = new Site(laboratory, base, request.screen, 'tela-' + randomUUID())
  const sample = samples[request.round % samples.length] ?? { cents: 15_000, note: '' }
  const { sale } = await site.act({
    kind: 'create-sale',
    cents: sample.cents,
    installments: 1,
    date: '2026-12-20',
  })
  await site.act({ kind: 'edit-note', sale, note: sample.note })
  const kept = laboratory.reader(base).sale(sale)
  const data = kept && {
    cents: kept.cents,
    installments: kept.installments.length,
    note: kept.note,
  }
  return { request, ports, site, sale, data }
}

/** Run the steps in order until one fails. The others stay as skipped. */
async function follow(page: Page, prepared: Prepared, run: TestRun) {
  const { request, ports } = prepared
  for (const step of request.spec.steps) {
    const started = performance.now()
    const failure = await perform(page, step, prepared).then(() => undefined, failureOf)
    ports.signal.throwIfAborted()
    const status = failure ? 'failed' : 'passed'
    const ms = Math.round(performance.now() - started)
    run.steps.push({ id: step.id, text: stepText(step), status, ms })
    if (failure) return { failure, step }
  }
  return
}

function readRecords({ request, ports, sale }: Prepared) {
  const { spec } = request
  const typed = spec.steps.find((step) => step.action === 'fill')
  const reader = ports.laboratory.reader(base)
  return readTruth(spec.truth, reader, sale, typed?.action === 'fill' ? typed.value : '')
}

async function record(page: Page, prepared: Prepared, run: TestRun) {
  const { request, ports } = prepared
  const stopped = await follow(page, prepared, run)
  if (stopped) {
    run.status = 'failed'
    run.kind = stopped.failure.kind
    run.observed = stopped.failure.observed
    for (const step of request.spec.steps.slice(run.steps.length))
      run.steps.push({ id: step.id, text: stepText(step), status: 'skipped', ms: 0 })
  }
  // Records only prove the rule when everything before the comparison really happened.
  const compared = !stopped || stopped.step.action === 'expect'
  if (compared && run.kind !== 'environment') run.truth = readRecords(prepared)
  if (run.kind === 'environment') return
  run.fields = await readFields(page)
  run.screenshot = ports.keep('image/png', await page.screenshot())
}

function emptyRun({ spec, screen }: RunRequest, sale: string): TestRun {
  const { expected } = comparison(spec)
  return {
    spec: spec.id,
    digest: digestOf(spec),
    screen,
    version: labVersion,
    sale,
    status: 'passed',
    kind: '',
    expected,
    observed: expected,
    steps: [],
    fields: [],
    truth: undefined,
    screenshot: '',
    started: new Date().toISOString(),
    ms: 0,
  }
}

/** Execute one declarative test in the browser, with restored data, and record what happened. */
export async function runTest(
  browser: Browser,
  ports: RunnerPorts,
  request: RunRequest,
): Promise<TestRun> {
  ports.signal.throwIfAborted()
  const prepared = await prepare(ports, request)
  const run = emptyRun(request, prepared.sale)
  if (prepared.data) run.data = prepared.data
  const started = performance.now()
  try {
    const context = await browser.newContext({ viewport: { width: 1000, height: 640 } })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await serveSite(page, prepared.site)
      await record(page, prepared, run)
    } finally {
      await context.close()
    }
  } catch (error) {
    ports.signal.throwIfAborted()
    Object.assign(run, environmentFailure(failureOf(error).observed))
  }
  run.ms = Math.round(performance.now() - started)
  return run
}

const environmentFailure = (observed: string) =>
  ({ status: 'failed', kind: 'environment', observed, truth: undefined }) as const

/** Record of a test that could not start, because no browser opened. */
export function blockedRun(request: RunRequest, reason: string): TestRun {
  const steps = request.spec.steps.map((step) => ({
    id: step.id,
    text: stepText(step),
    status: 'skipped' as const,
    ms: 0,
  }))
  return { ...emptyRun(request, ''), ...environmentFailure(reason), steps }
}
