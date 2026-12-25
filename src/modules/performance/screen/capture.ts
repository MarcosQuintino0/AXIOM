import type { Page } from 'playwright'

import { median } from '../shared/statistics.js'
import { type DebuggableBrowser, launchDebuggable, openNetworkPanel } from './devtools.js'
import type { ScreenEnvironment } from './environment.js'
import { type Guard, readOnly, redirectProblem } from './guard.js'
import type { Mark } from './mark.js'
import { type ApiCall, watchApi } from './network.js'
import { isOwnOrigin } from './origins.js'
import { assertCleanAddress, safeScreenshot } from './privacy.js'
import type { ScreenScript, Step } from './script.js'

export interface CaptureInput {
  environment: ScreenEnvironment
  script: ScreenScript
  /** Steps with the variables already replaced, and the values that must never be shown. */
  steps: Step[]
  secrets: string[]
  /** Address of the local API, to refuse a frontend that points elsewhere. */
  api?: string
  /** Path prefix of the mission address, the only one accepted before the API path. */
  prefix?: string
  /** Pause between visits. */
  gapMs: number
  timeoutMs?: number
  channels?: readonly string[]
}

export interface Capture {
  visitas: { endereco: string; status: number; tempo_ms: number }[]
  mediana_ms: number
  visita_da_imagem: number
  navegador: string
  tela: Buffer
  rede: Buffer
  /** Where the time of the pictured call is written in `rede`, when it was found. */
  marca?: Mark
  bloqueadas: string[]
}

type Visit = ApiCall & { tela: Buffer; rede: Buffer; marca: Mark }

const BLANK = '/__qa_performance_blank__'

/** Empty page of the same origin, answered by the browser itself. */
async function blank(page: Page, origin: string): Promise<void> {
  await page.goto(origin + BLANK)
}

/** The origin of the field's own frame is checked right before typing into that very element. */
async function fill(
  page: Page,
  step: { preencher: string; valor: string },
  origem: string,
): Promise<boolean> {
  const field = await page.locator(step.preencher).elementHandle()
  await field.waitForElementState('editable')
  const frame = await field.ownerFrame()
  if (!frame || new URL(frame.url()).origin !== origem) return false
  await field.fill(step.valor)
  return true
}

/** False when the step would type on another site. */
async function runStep(page: Page, step: Step, origem: string): Promise<boolean> {
  if ('preencher' in step) return fill(page, step, origem)
  if ('abrir' in step) await page.goto(origem + step.abrir)
  else if ('clicar' in step) await page.locator(step.clicar).click()
  else await page.locator(step.esperar).first().waitFor()
  return true
}

/** Sign in once. Errors name the step only, never the typed value. */
export async function enter(
  page: Page,
  input: Pick<CaptureInput, 'environment' | 'steps'>,
): Promise<void> {
  const { origem } = input.environment
  for (const [index, step] of input.steps.entries()) {
    const action = Object.keys(step)[0]
    const done = await runStep(page, step, origem).catch(() => {
      throw new Error(`entrar[${index}] (${action}) não funcionou na tela`)
    })
    if (!done)
      throw new Error(`entrar[${index}]: a página saiu de ${origem}; nada é digitado em outro site`)
  }
}

/** A local frontend must call the mission API or go through its own address. */
function assertExpectedTarget(input: CaptureInput, address: string): void {
  if (!input.environment.local || !input.api) return
  const url = new URL(address)
  if (!isOwnOrigin(url, { ...input.environment, api: input.api }))
    throw new Error(
      `O frontend chamou ${url.origin}, e não a versão ligada em ${input.api}. Aponte o frontend para api.endereco.`,
    )
}

/** Refuse evidence after anything left the places the screen may be. */
function assertStayed(page: Page, input: CaptureInput, guard: Guard): void {
  const { origem } = input.environment
  const [problem] = guard.problems
  const moved = new URL(page.url()).origin
  if (problem) throw new Error(problem + '. O print não é salvo')
  if (moved !== origem)
    throw new Error(`A tela foi para outra origem (${moved}): o print não é salvo`)
}

/**
 * The guard hears about a redirect from the page, and that notice can come late. The session that
 * times the call sees every redirect of the page itself, so the picture is refused from there too.
 */
function assertNotRedirected(watch: Session['watch'], input: CaptureInput): void {
  const targets = { ...input.environment, ...(input.api ? { api: input.api } : {}) }
  for (const { from, to } of watch.redirects()) {
    const problem = redirectProblem(from, to, targets)
    if (problem) throw new Error(problem + '. O print não é salvo')
  }
}

async function openScreen(page: Page, input: CaptureInput): Promise<void> {
  const address = input.environment.origem + input.script.caminho
  const response = await page.goto(address).catch(() => null)
  if (!response || response.status() >= 400)
    throw new Error(
      `A tela não respondeu em ${address}${response ? ` (status ${response.status()})` : ''}. Confira se o frontend está no ar.`,
    )
  await page
    .locator(input.script.pronto)
    .first()
    .waitFor()
    .catch(() => {
      throw new Error(
        `A tela abriu, mas "${input.script.pronto}" não apareceu (entrou no sistema?)`,
      )
    })
}

interface Session {
  page: Page
  guard: Guard
  watch: Awaited<ReturnType<typeof watchApi>>
  panel: Awaited<ReturnType<typeof openNetworkPanel>>
}

async function visit({ page, guard, watch, panel }: Session, input: CaptureInput): Promise<Visit> {
  watch.reset()
  await openScreen(page, input)
  assertStayed(page, input, guard)
  const call = await watch.next(input.timeoutMs ?? 30_000)
  assertNotRedirected(watch, input)
  assertExpectedTarget(input, call.url)
  assertCleanAddress(call.url, input.secrets)
  const tela = await safeScreenshot(page, input.script.esconder, input.secrets)
  const picture = await panel.capture(call)
  // Every row of the picture is checked, including calls made after the measured one.
  for (const address of watch.listed()) assertCleanAddress(address, input.secrets)
  assertNotRedirected(watch, input)
  assertStayed(page, input, guard)
  return { ...call, tela, ...picture }
}

async function visitAll(
  chrome: DebuggableBrowser,
  page: Page,
  guard: Guard,
  input: CaptureInput,
): Promise<Visit[]> {
  const { script, environment } = input
  const context = page.context()
  const prefix = input.prefix ?? ''
  const watch = await watchApi(await context.newCDPSession(page), script.api, prefix)
  await blank(page, environment.origem)
  const api = { rule: script.api, prefix }
  const timeout = input.timeoutMs ?? 30_000
  const panel = await openNetworkPanel(chrome, { context, page }, api, timeout)
  const visits: Visit[] = []
  for (let index = 0; index < script.visitas; index++) {
    if (index) {
      await blank(page, environment.origem)
      await new Promise((resolve) => setTimeout(resolve, input.gapMs))
    }
    // What the guard saw explains a failed visit better than the timeout it caused.
    visits.push(
      await visit({ page, guard, watch, panel }, input).catch((error: unknown) => {
        const [problem] = guard.problems
        throw problem ? new Error(problem + '. O print não é salvo', { cause: error }) : error
      }),
    )
  }
  return visits
}

/** Visit whose time is closest to the median of all. */
export function medianVisit(times: readonly number[]): number {
  const middle = median(times)
  const distances = times.map((time) => Math.abs(time - middle))
  return distances.indexOf(Math.min(...distances))
}

async function visitInBrowser(chrome: DebuggableBrowser, input: CaptureInput): Promise<Capture> {
  const context = await chrome.browser.newContext({
    viewport: { width: 1100, height: 500 },
    locale: 'pt-BR',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(input.timeoutMs ?? 30_000)
  const guard = await readOnly(context, {
    ...input.environment,
    ...(input.api ? { api: input.api } : {}),
  })
  const page = await context.newPage()
  await page.route('**' + BLANK, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>.</title>' }),
  )
  await enter(page, input)
  const visits = await visitAll(chrome, page, guard, input)
  const chosen = medianVisit(visits.map((visit) => visit.tempo_ms))
  const { tela, rede, marca } = visits[chosen]!
  return {
    visitas: visits.map((v) => ({ endereco: v.url, status: v.status, tempo_ms: v.tempo_ms })),
    mediana_ms: median(visits.map((visit) => visit.tempo_ms)),
    visita_da_imagem: chosen,
    navegador: chrome.name,
    tela,
    rede,
    marca,
    bloqueadas: [...guard.blocked],
  }
}

/** Open the screen in a disposable browser and keep the pictures of the median visit. */
export async function captureScreen(input: CaptureInput): Promise<Capture> {
  const chrome = await launchDebuggable(input.channels, input.environment.local)
  try {
    return await visitInBrowser(chrome, input)
  } finally {
    await chrome.browser.close()
  }
}
