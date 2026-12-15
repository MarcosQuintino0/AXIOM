import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { assertInScope } from './scope.js'

const ACTIONS = ['goto', 'fill', 'click', 'wait'] as const
const MAX_STEPS = 20
const STEP_TIMEOUT_MS = 5000
const TOTAL_TIMEOUT_MS = 40_000
const REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g

type Action = (typeof ACTIONS)[number]

interface BrowserStep {
  acao: Action
  seletor?: string | undefined
  valor?: string | undefined
  url?: string | undefined
  ms?: number | undefined
}

export interface BrowserScript {
  inicio: string
  passos: BrowserStep[]
  captura: boolean
  variaveis: string[]
}

type Env = Record<string, string | undefined>

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function readStep(value: unknown, index: number): BrowserStep {
  if (!isRecord(value)) throw new Error(`roteiro: passo ${index + 1} deve ser um objeto`)
  const action = ACTIONS.find((item) => item === value['acao'])
  if (!action) throw new Error(`roteiro: passo ${index + 1} precisa de acao: ${ACTIONS.join(', ')}`)
  const ms = typeof value['ms'] === 'number' ? Math.min(5000, Math.max(0, value['ms'])) : undefined
  const step = {
    acao: action,
    seletor: optionalText(value['seletor']),
    valor: optionalText(value['valor']),
    url: optionalText(value['url']),
    ms,
  }
  if (action === 'goto' && !step.url)
    throw new Error(`roteiro: passo ${index + 1} (goto) precisa de url`)
  if ((action === 'fill' || action === 'click') && !step.seletor)
    throw new Error(`roteiro: passo ${index + 1} (${action}) precisa de seletor`)
  if (action === 'fill' && step.valor === undefined)
    throw new Error(`roteiro: passo ${index + 1} (fill) precisa de valor`)
  return step
}

/** Validate the small JSON file that describes the browser check. */
export function parseBrowserScript(value: unknown): BrowserScript {
  if (!isRecord(value)) throw new Error('roteiro: o arquivo deve conter um objeto JSON')
  const start = optionalText(value['inicio'])
  if (!start) throw new Error('roteiro: "inicio" (URL inicial) é obrigatório')
  const steps = Array.isArray(value['passos']) ? value['passos'] : []
  if (steps.length > MAX_STEPS) throw new Error(`roteiro: no máximo ${MAX_STEPS} passos`)
  const names = Array.isArray(value['variaveis']) ? value['variaveis'] : []
  return {
    inicio: start,
    passos: steps.map(readStep),
    captura: value['captura'] === true,
    variaveis: names.filter((item): item is string => typeof item === 'string'),
  }
}

/** Problems that make a script unusable for this mission, before any browser starts. */
export function browserScriptProblems(script: BrowserScript, mission: SecurityMission): string[] {
  const problems: string[] = []
  if (mission.intensidade === 'passivo') {
    const active = script.passos.filter((step) => step.acao === 'fill' || step.acao === 'click')
    if (active.length)
      problems.push('intensidade passivo permite só navegação (goto, wait); sem fill nem click')
  }
  const urls = [script.inicio, ...script.passos.flatMap((step) => (step.url ? [step.url] : []))]
  for (const url of urls) {
    try {
      assertInScope(url.replace(REFERENCE, 'x'), mission)
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error))
    }
  }
  return problems
}

function fill(text: string, env: Env, allowed: ReadonlySet<string>): string {
  return text.replace(REFERENCE, (_all, braced?: string, bare?: string) => {
    const name = braced ?? bare ?? ''
    if (name !== 'BASE' && !allowed.has(name))
      throw new Error(`roteiro: a variável ${name} não está em "variaveis"`)
    const value = env[name]
    if (value === undefined) throw new Error(`roteiro: a variável ${name} não está exportada`)
    return value
  })
}

export interface BrowserOutcome {
  finalUrl: string
  blocked: string[]
  dialogs: string[]
  consoleErrors: number
  /** In-scope redirect hops followed for the requests of the page. */
  redirects: string[]
  screenshot?: string | undefined
}

function isLocalScheme(url: string): boolean {
  return /^(?:data|blob|about):/i.test(url)
}

async function execute(
  page: import('playwright').Page,
  step: BrowserStep,
  helpers: { text: (value: string) => string },
): Promise<void> {
  const timeout = STEP_TIMEOUT_MS
  if (step.acao === 'goto')
    await page.goto(helpers.text(step.url ?? ''), { timeout, waitUntil: 'load' })
  else if (step.acao === 'fill')
    await page.fill(step.seletor ?? '', helpers.text(step.valor ?? ''), { timeout })
  else if (step.acao === 'click') await page.click(step.seletor ?? '', { timeout })
  else await page.waitForTimeout(step.ms ?? 500)
}

/**
 * Run the script in headless Chromium. Every request is intercepted: addresses inside the mission
 * scope proceed, everything else is aborted and recorded, so a redirect to a foreign host is proven
 * without contacting it. Dialogs are dismissed and recorded.
 */
export async function runBrowserCheck(
  script: BrowserScript,
  mission: SecurityMission,
  options: { env?: Env; evidenceDir?: string } = {},
): Promise<BrowserOutcome> {
  const problems = browserScriptProblems(script, mission)
  if (problems.length) throw new Error(problems.join('\n'))
  const env = options.env ?? process.env
  const allowed = new Set(script.variaveis)
  const text = (value: string) => fill(value, env, allowed)
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true, timeout: TOTAL_TIMEOUT_MS })
  const outcome: BrowserOutcome = {
    finalUrl: '',
    blocked: [],
    dialogs: [],
    consoleErrors: 0,
    redirects: [],
  }
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' })
    context.setDefaultTimeout(STEP_TIMEOUT_MS)
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = request.url()
      const reason = blockReason(url, request.method(), mission)
      if (reason === undefined) return forward(route, mission, outcome)
      outcome.blocked.push(`tentou acessar ${url}: ${reason}`)
      return route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    watch(page, outcome)
    await play(page, script, text, outcome)
    outcome.finalUrl = page.url()
    if (script.captura && options.evidenceDir) {
      outcome.screenshot = join(options.evidenceDir, 'navegador.png')
      await page.screenshot({ path: outcome.screenshot })
    }
  } finally {
    await browser.close()
  }
  return outcome
}

function watch(page: import('playwright').Page, outcome: BrowserOutcome): void {
  page.on('dialog', (dialog) => {
    outcome.dialogs.push(`${dialog.type()}: ${dialog.message()}`)
    void dialog.dismiss()
  })
  page.on('console', (message) => {
    if (message.type() === 'error') outcome.consoleErrors++
  })
}

async function play(
  page: import('playwright').Page,
  script: BrowserScript,
  text: (value: string) => string,
  outcome: BrowserOutcome,
): Promise<void> {
  const steps: BrowserStep[] = [{ acao: 'goto', url: script.inicio }, ...script.passos]
  const deadline = Date.now() + TOTAL_TIMEOUT_MS
  for (const step of steps) {
    if (Date.now() > deadline) throw new Error('roteiro: tempo total esgotado')
    await execute(page, step, { text }).catch((error: unknown) => {
      const first = error instanceof Error ? error.message.split('\n')[0] : 'erro'
      outcome.blocked.push(`passo ${step.acao} falhou: ${first}`)
    })
  }
}

const MAX_HOPS = 5

/**
 * Fetch an in-scope request and follow redirects here, one hop at a time, because the browser
 * would follow a fulfilled redirect without asking again. A hop outside the scope is recorded
 * and the request is aborted, so the foreign host is never contacted.
 */
async function forward(
  route: import('playwright').Route,
  mission: SecurityMission,
  outcome: BrowserOutcome,
): Promise<void> {
  const method = route.request().method()
  let target = route.request().url()
  if (isLocalScheme(target)) return route.continue()
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const response = await route.fetch({ url: target, maxRedirects: 0, timeout: STEP_TIMEOUT_MS })
    const location = response.headers()['location']
    if (response.status() < 300 || response.status() > 399 || !location)
      return route.fulfill({ response })
    target = new URL(location, target).href
    const reason = blockReason(target, method, mission)
    if (reason !== undefined) {
      outcome.blocked.push(`tentou acessar ${target}: ${reason}`)
      return route.abort('blockedbyclient')
    }
    outcome.redirects.push(target)
  }
  return route.abort('failed')
}

function blockReason(url: string, method: string, mission: SecurityMission): string | undefined {
  if (isLocalScheme(url)) return undefined
  if (mission.intensidade === 'passivo' && method !== 'GET' && method !== 'HEAD')
    return `bloqueado (${method} não é permitido em missão passiva)`
  try {
    assertInScope(url, mission)
    return undefined
  } catch {
    return 'bloqueado (fora do escopo da missão)'
  }
}

/** Compact text report for the console. */
export function describeOutcome(outcome: BrowserOutcome): string {
  return [
    `URL final: ${outcome.finalUrl}`,
    `Navegações bloqueadas: ${outcome.blocked.length ? '\n- ' + outcome.blocked.join('\n- ') : 'nenhuma'}`,
    `Diálogos JS: ${outcome.dialogs.length ? '\n- ' + outcome.dialogs.join('\n- ') : 'nenhum'}`,
    ...(outcome.redirects.length
      ? [`Redirecionamentos dentro do escopo: ${outcome.redirects.join(' -> ')}`]
      : []),
    `Erros de console: ${outcome.consoleErrors}`,
    ...(outcome.screenshot ? [`Captura de tela: ${outcome.screenshot}`] : []),
  ].join('\n')
}
