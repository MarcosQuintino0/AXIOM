import type { Page } from 'playwright'

import { isLoopback } from '../mission.js'
import { median } from '../statistics.js'
import { type DebuggableBrowser, launchDebuggable, openNetworkPanel } from './devtools.js'
import type { ScreenEnvironment } from './environment.js'
import { readOnly } from './guard.js'
import { type ApiCall, watchApi } from './network.js'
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
  bloqueadas: string[]
}

type Visit = ApiCall & { tela: Buffer; rede: Buffer }

const BLANK = '/__qa_performance_blank__'

/** Empty page of the same origin, answered by the browser itself. */
async function blank(page: Page, origin: string): Promise<void> {
  await page.goto(origin + BLANK)
}

async function runStep(page: Page, step: Step, origin: string): Promise<void> {
  if ('abrir' in step) await page.goto(origin + step.abrir)
  else if ('clicar' in step) await page.locator(step.clicar).click()
  else if ('esperar' in step) await page.locator(step.esperar).first().waitFor()
  else await page.locator(step.preencher).fill(step.valor)
}

/** Sign in once. Errors name the step only, never the typed value. */
async function enter(page: Page, input: CaptureInput): Promise<void> {
  const { origem } = input.environment
  for (const [index, step] of input.steps.entries()) {
    const action = Object.keys(step)[0]
    if ('preencher' in step && new URL(page.url()).origin !== origem)
      throw new Error(`entrar[${index}]: a página saiu de ${origem}; nada é digitado em outro site`)
    await runStep(page, step, origem).catch(() => {
      throw new Error(`entrar[${index}] (${action}) não funcionou na tela`)
    })
  }
}

/** A local frontend must talk to this machine, on its own port or on the API of the mission. */
function assertExpectedTarget(input: CaptureInput, address: string): void {
  if (!input.environment.local || !input.api) return
  const url = new URL(address)
  const ports = [new URL(input.api).port, new URL(input.environment.origem).port]
  if (!isLoopback(url.hostname) || !ports.includes(url.port))
    throw new Error(
      `O frontend chamou ${url.origin}, e não a versão ligada em ${input.api}. Aponte o frontend para api.endereco.`,
    )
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

async function visitAll(
  chrome: DebuggableBrowser,
  page: Page,
  input: CaptureInput,
): Promise<Visit[]> {
  const { script, environment } = input
  const timeout = input.timeoutMs ?? 30_000
  const context = page.context()
  const watch = await watchApi(await context.newCDPSession(page), script.api)
  await blank(page, environment.origem)
  const panel = await openNetworkPanel(chrome, { context, page }, script.api, timeout)
  const visits: Visit[] = []
  for (let index = 0; index < script.visitas; index++) {
    if (index) {
      await blank(page, environment.origem)
      await new Promise((resolve) => setTimeout(resolve, input.gapMs))
    }
    watch.reset()
    await openScreen(page, input)
    const call = await watch.next(timeout)
    assertExpectedTarget(input, call.url)
    assertCleanAddress(call.url, input.secrets)
    const tela = await safeScreenshot(page, script.esconder, input.secrets)
    visits.push({ ...call, tela, rede: await panel.capture(call.tempo_ms) })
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
  const blocked = await readOnly(context, input.environment.permitir)
  const page = await context.newPage()
  await page.route('**' + BLANK, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>.</title>' }),
  )
  await enter(page, input)
  const visits = await visitAll(chrome, page, input)
  const chosen = medianVisit(visits.map((visit) => visit.tempo_ms))
  const { tela, rede } = visits[chosen]!
  return {
    visitas: visits.map((v) => ({ endereco: v.url, status: v.status, tempo_ms: v.tempo_ms })),
    mediana_ms: median(visits.map((visit) => visit.tempo_ms)),
    visita_da_imagem: chosen,
    navegador: chrome.name,
    tela,
    rede,
    bloqueadas: [...blocked],
  }
}

/** Open the screen in a disposable browser and keep the pictures of the median visit. */
export async function captureScreen(input: CaptureInput): Promise<Capture> {
  const chrome = await launchDebuggable(input.channels)
  try {
    return await visitInBrowser(chrome, input)
  } finally {
    await chrome.browser.close()
  }
}
