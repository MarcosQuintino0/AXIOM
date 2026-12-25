import type { Browser, BrowserContext, Page } from 'playwright'

import { enter } from '../capture.js'
import { CHANNELS, launchDebuggable } from '../devtools.js'
import { type Guard, readOnly } from '../guard.js'
import type { Targets } from '../origins.js'
import { expandScript, type Step } from '../script.js'
import type { Place } from './reread.js'
import { QUIET_SCRIPT, settle } from './settle.js'
import { type Situation, situationsOf, WINDOWS } from './situations.js'
import { takeSnapshot } from './snapshot.js'
import { type SimulatedState, simulateState } from './state.js'
import type { Janela, ReadInput, ScreenReading, SituationReading } from './types.js'
import { type PageWatch, watchPage } from './watch.js'

const BLANK = '/__qa_behavior_blank__'
const DEFAULT_TIMEOUT_MS = 15_000

interface Opened {
  context: BrowserContext
  page: Page
  guard: Guard
}

function targetsOf(input: ReadInput): Targets {
  return { ...input.environment, ...(input.api ? { api: input.api } : {}) }
}

/** A clean profile, guarded and signed in, stopped on an empty page of the screen origin. */
async function openFresh(browser: Browser, input: ReadInput, janela: Janela): Promise<Opened> {
  const context = await browser.newContext({
    viewport: WINDOWS[janela],
    locale: 'pt-BR',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const guard = await readOnly(context, targetsOf(input))
  await context.addInitScript({ content: QUIET_SCRIPT })
  const page = await context.newPage()
  await page.route('**' + BLANK, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>.</title>' }),
  )
  if (input.steps.length) {
    await enter(page, input)
    // A login that ends by waiting for the next screen is over; otherwise it may be on its way.
    if (!('esperar' in input.steps.at(-1)!))
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined)
  }
  await page.goto(input.environment.origem + BLANK)
  return { context, page, guard }
}

/** `preencher` on a list of choices picks the option, which typing cannot do. */
async function runStep(page: Page, step: Step, input: ReadInput): Promise<void> {
  if ('preencher' in step) {
    const field = page.locator(step.preencher)
    if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
      await field.selectOption(step.valor)
      return
    }
  }
  await enter(page, { environment: input.environment, steps: [step] })
}

/** Why a step failed, in a way that says what to change in the script. */
async function explain(page: Page, step: Step, index: number): Promise<string> {
  const [action, target] = Object.entries(step)[0]!
  const text = `o passo ${index + 1} (${action} ${String(target)}) não funcionou`
  if (!('clicar' in step) && !('preencher' in step)) return text
  const found = await page
    .locator(String(target))
    .count()
    .catch(() => 1)
  return found > 1
    ? `${text}: o seletor aponta ${found} elementos; aponte um só, por exemplo com " >> nth=0"`
    : text
}

/** Run the steps one at a time so that the failing one can be named. */
async function runSteps(
  page: Page,
  steps: Step[],
  input: ReadInput,
  watch: PageWatch,
): Promise<string[]> {
  for (const [index, step] of steps.entries()) {
    try {
      await runStep(page, step, input)
    } catch {
      return [await explain(page, step, index)]
    }
    await settle(page, watch)
  }
  return []
}

/** What is followed while the screen is open. */
interface Observed {
  watch: PageWatch
  state: SimulatedState | undefined
}

/** Open the screen and do what the situation asks; problems are recorded, not thrown. */
async function play(
  page: Page,
  situation: Situation,
  input: ReadInput,
  { watch, state }: Observed,
): Promise<string[]> {
  const { script, environment } = input
  const expected = situation.estado?.esperar ?? script.pronto
  const response = await page
    .goto(environment.origem + script.caminho, { waitUntil: 'commit' })
    .catch(() => null)
  if (!response) throw new Error(`A tela não respondeu em ${environment.origem}${script.caminho}`)
  const appeared = await page
    .locator(expected)
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    )
  const failures = appeared ? [] : [`"${expected}" não apareceu`]
  // A delayed answer is read while it is still on its way: that is the loading screen, with
  // everything else in the page already in place.
  if (appeared) state?.hold()
  await settle(page, watch, state?.held)
  if (situation.estado?.atraso_ms) return failures
  if (!situation.passos.length || !appeared) return failures
  const { steps, secrets } = expandScript({ entrar: situation.passos }, process.env)
  input.secrets.push(...secrets)
  return [...failures, ...(await runSteps(page, steps, input, watch))]
}

async function readSituation(
  browser: Browser,
  input: ReadInput,
  situation: Situation,
  janela: Janela,
): Promise<SituationReading> {
  const { context, page, guard } = await openFresh(browser, input, janela)
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  try {
    const state = situation.estado
      ? await simulateState(context, situation.estado, targetsOf(input), timeoutMs)
      : undefined
    const watch = watchPage(page, input.secrets, BLANK)
    const failures = await play(page, situation, input, { watch, state })
    const shot = await takeSnapshot(page, input.script.esconder, input.secrets)
    // The loading screen is read early; the calls still on their way are counted all the same.
    state?.release()
    if (situation.estado?.atraso_ms) await settle(page, watch)
    if (state && !state.used()) failures.push(`a chamada ${situation.estado!.api} não aconteceu`)
    const [problem] = guard.problems
    if (problem) throw new Error(problem + '. A leitura não vale como prova')
    return {
      situacao: situation.nome,
      janela,
      ...shot,
      console: [...watch.console],
      falhas_de_rede: [...watch.failures, ...[...guard.blocked].map((item) => 'barrada: ' + item)],
      chamadas: watch.calls,
      simultaneas: watch.maxSimultaneous(),
      chamadas_de_dados: watch.liveData(),
      downloads: await Promise.all(watch.downloads),
      falhas: failures,
    }
  } finally {
    await context.close()
  }
}

/**
 * Read every situation of the script, or only the ones asked, in both windows, from one version
 * that is already up. The two windows are read side by side, each in its own clean profile.
 */
export async function readVersion(
  input: ReadInput,
  only?: readonly Place[],
): Promise<ScreenReading> {
  const own = { ...input, secrets: [...input.secrets] }
  const chrome = await launchDebuggable(CHANNELS, input.environment.local)
  const readWindow = async (janela: Janela) => {
    const readings: SituationReading[] = []
    const wanted = (nome: string) =>
      !only || only.some((place) => place.janela === janela && place.situacao === nome)
    for (const situation of situationsOf(input.script).filter((item) => wanted(item.nome)))
      readings.push(await readSituation(chrome.browser, own, situation, janela))
    return readings
  }
  try {
    // type rationale: WINDOWS is declared with one entry per Janela and nothing else.
    const windows = await Promise.all((Object.keys(WINDOWS) as Janela[]).map(readWindow))
    return { situacoes: windows.flat() }
  } finally {
    await chrome.browser.close()
  }
}
