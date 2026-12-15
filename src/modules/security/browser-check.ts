import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { type FilterProxy, startFilterProxy } from './browser-proxy.js'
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

const INJECTION = /<|%3c|javascript:|alert\(|onerror\s*=/i

function baseOf(mission: SecurityMission): string {
  return (mission.urls[0] ?? '').replace(/\/$/, '')
}

/** Replace $BASE with the mission address and any other variable with a placeholder. */
function expandForScope(url: string, base: string): string {
  return url.replace(REFERENCE, (_all, braced?: string, bare?: string) =>
    (braced ?? bare) === 'BASE' ? base : 'x',
  )
}

/** Problems that make a script unusable for this mission, before any browser starts. */
export function browserScriptProblems(script: BrowserScript, mission: SecurityMission): string[] {
  const problems = new Set<string>()
  if (mission.intensidade === 'passivo')
    problems.add('o navegador exige intensidade seguro (só goto/wait) ou ativo')
  const interactive = script.passos.some((step) => step.acao === 'fill' || step.acao === 'click')
  if (interactive && mission.intensidade !== 'ativo')
    problems.add('fill e click exigem intensidade ativo (podem enviar formulários)')
  const urls = [script.inicio, ...script.passos.flatMap((step) => (step.url ? [step.url] : []))]
  for (const url of urls) {
    const expanded = expandForScope(url, baseOf(mission))
    if (mission.intensidade !== 'ativo' && INJECTION.test(expanded))
      problems.add('URL com carga de injeção (<, %3C, javascript:, alert) exige intensidade ativo')
    try {
      assertInScope(expanded, mission)
    } catch (error) {
      problems.add(error instanceof Error ? error.message : String(error))
    }
  }
  return [...problems]
}

function fill(text: string, env: Env, allowed: ReadonlySet<string>, base: string): string {
  return text.replace(REFERENCE, (_all, braced?: string, bare?: string) => {
    const name = braced ?? bare ?? ''
    if (name !== 'BASE' && !allowed.has(name))
      throw new Error(`roteiro: a variável ${name} não está em "variaveis"`)
    const value = name === 'BASE' ? (env[name] ?? base) : env[name]
    if (value === undefined) throw new Error(`roteiro: a variável ${name} não está exportada`)
    return value
  })
}

export interface BrowserOutcome {
  finalUrl: string
  blocked: string[]
  dialogs: string[]
  consoleErrors: number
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

function blockReason(url: string, method: string, mission: SecurityMission): string | undefined {
  if (isLocalScheme(url)) return undefined
  if (mission.intensidade !== 'ativo' && method !== 'GET' && method !== 'HEAD')
    return `bloqueado (${method} exige intensidade ativo)`
  try {
    assertInScope(url, mission)
    return undefined
  } catch {
    return 'bloqueado (fora do escopo da missão)'
  }
}

type Context = import('playwright').BrowserContext

/** Request and WebSocket guards of the browser context. Handlers never throw. */
async function guard(context: Context, mission: SecurityMission, outcome: BrowserOutcome) {
  await context.route('**/*', async (route) => {
    try {
      const request = route.request()
      const reason = blockReason(request.url(), request.method(), mission)
      if (reason === undefined) return await route.continue()
      outcome.blocked.push(`tentou acessar ${request.url()}: ${reason}`)
      return await route.abort('blockedbyclient')
    } catch {
      return route.abort('failed').catch(() => undefined)
    }
  })
  await context.routeWebSocket(/.*/, (socket) => {
    const reason = blockReason(socket.url().replace(/^ws/i, 'http'), 'GET', mission)
    if (reason === undefined) return void socket.connectToServer()
    outcome.blocked.push(`tentou abrir WebSocket ${socket.url()}: ${reason}`)
    return void socket.close()
  })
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

/** Chromium arguments that send every byte through the filter proxy and stop speculation. */
function launchArguments(proxy: FilterProxy): string[] {
  const exclude = ['127.0.0.1', 'localhost', ...proxy.hosts].map((host) => 'EXCLUDE ' + host)
  return [
    `--proxy-server=http://127.0.0.1:${proxy.port}`,
    '--proxy-bypass-list=<-loopback>',
    `--host-resolver-rules=MAP * ~NOTFOUND, ${exclude.join(', ')}`,
    '--dns-prefetch-disable',
    '--disable-features=SpeculationRulesPrefetch,Prerender2,NetworkPrediction,PrefetchProxy,NoStatePrefetch',
    '--disable-quic',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ]
}

interface SessionInput {
  script: BrowserScript
  mission: SecurityMission
  text: (value: string) => string
  evidenceDir?: string | undefined
}

async function session(
  input: SessionInput,
  outcome: BrowserOutcome,
  proxy: FilterProxy,
): Promise<void> {
  const { script, mission, ...options } = input
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    headless: true,
    timeout: TOTAL_TIMEOUT_MS,
    args: launchArguments(proxy),
  })
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
    context.setDefaultTimeout(STEP_TIMEOUT_MS)
    await guard(context, mission, outcome)
    const page = await context.newPage()
    watch(page, outcome)
    await play(page, script, options.text, outcome)
    outcome.finalUrl = page.url()
    if (script.captura && options.evidenceDir) {
      outcome.screenshot = join(options.evidenceDir, 'navegador.png')
      await page.screenshot({ path: outcome.screenshot })
    }
  } finally {
    await browser.close()
  }
}

/**
 * Run the script in headless Chromium behind a local filtering proxy. The proxy and the route
 * layer refuse and record everything outside the mission scope, so a redirect, a WebSocket or a
 * prefetch to a foreign host is proven without contacting it. A failure still returns the partial
 * result.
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
  const text = (value: string) => fill(value, env, allowed, baseOf(mission))
  const outcome: BrowserOutcome = { finalUrl: '', blocked: [], dialogs: [], consoleErrors: 0 }
  const proxy = await startFilterProxy(mission)
  try {
    await session({ script, mission, text, evidenceDir: options.evidenceDir }, outcome, proxy)
  } catch (error) {
    outcome.blocked.push(`erro: ${error instanceof Error ? error.message.split('\n')[0] : 'falha'}`)
  } finally {
    await proxy.close()
  }
  outcome.blocked.push(...proxy.blocked.filter((item) => !outcome.blocked.includes(item)))
  return outcome
}

/** Compact text report for the console. */
export function describeOutcome(outcome: BrowserOutcome): string {
  return [
    `URL final: ${outcome.finalUrl || '(não carregou)'}`,
    `Navegações bloqueadas: ${outcome.blocked.length ? '\n- ' + outcome.blocked.join('\n- ') : 'nenhuma'}`,
    `Diálogos JS: ${outcome.dialogs.length ? '\n- ' + outcome.dialogs.join('\n- ') : 'nenhum'}`,
    `Erros de console: ${outcome.consoleErrors}`,
    ...(outcome.screenshot ? [`Captura de tela: ${outcome.screenshot}`] : []),
  ].join('\n')
}
