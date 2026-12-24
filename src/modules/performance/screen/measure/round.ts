import type {
  PerfilDeTela,
  TipoDeVisita,
  VisitaMedida,
} from '../../../../contracts/screen-measure.js'
import { audit, clearCache, type Run } from './audit.js'
import { apiCalls, mainDocument } from './calls.js'
import type { TraceEvent } from './hot.js'
import { mainTasks, type Report, rows, visitMetrics } from './metrics.js'
import { type NetRequest, readNetwork } from './netlog.js'
import { readShifts, type ShiftCause } from './shifts.js'
import { splitTime } from './split.js'
import { openTab, type Tab, type TabInput } from './tab.js'

export interface RoundInput extends TabInput {
  path: string
  profile: PerfilDeTela
  visits: number
  /** Unmeasured visit pairs before the first one, to warm server, backend and browser. */
  warmup?: number
  /** After the measured visits, visit once more with the CPU profiler, only to explain causes. */
  profileCpu?: boolean
  /** Collect only the numbers, without what explains causes. */
  onlyMetrics?: boolean
}

/** A visit that passed every check, with what the causes are read from. */
export interface MeasuredVisit {
  visit: VisitaMedida
  run: Run
  requests: NetRequest[]
  /** What moved on the page and what was inserted above it. */
  shifts: ShiftCause[]
}

export interface Round {
  visits: MeasuredVisit[]
  browser: string
  blocked: string[]
  /** CPU samples of one extra visit, present when `profileCpu` was asked and it was useful. */
  profile?: TraceEvent[] | undefined
}

/** A main thread task this long makes the extra profiled visit worth its time. */
const PROFILE_TASK_MS = 100

const sameScreen = (address: string, expected: URL): boolean => {
  const url = new URL(address)
  const trimmed = (path: string) => path.replace(/\/+$/, '') || '/'
  return url.origin === expected.origin && trimmed(url.pathname) === trimmed(expected.pathname)
}

/** Why the visit cannot give a number, or undefined when it can. */
export function visitProblem(
  report: Report,
  requests: readonly NetRequest[],
  expected: URL,
  ready: number | null,
): string | undefined {
  if (report.runtimeError)
    return `o navegador não conseguiu abrir a tela (${report.runtimeError.code})`
  const status = mainDocument(requests)?.status ?? 200
  if (status >= 400) return `a tela respondeu com status ${status}`
  if (!sameScreen(report.finalDisplayedUrl, expected))
    return `a tela terminou em ${new URL(report.finalDisplayedUrl).pathname}, não em ${expected.pathname} (a entrada caiu no login?)`
  if (ready === null)
    return 'o seletor de "pronto" não apareceu (entrou no sistema? o seletor está certo?)'
  return undefined
}

async function assertSound(tab: Tab): Promise<void> {
  await tab.guard.check()
  const [problem] = tab.guard.problems
  if (problem) throw new Error(problem + '. Nada foi gravado')
}

async function measureVisit(
  tab: Tab,
  input: RoundInput,
  kind: TipoDeVisita,
  numero: number,
): Promise<MeasuredVisit> {
  const expected = new URL(input.path, input.environment.origem)
  if (kind === 'primeira') await clearCache(tab)
  const run = await audit(tab, expected.href, {
    profile: input.profile,
    timeoutMs: input.timeoutMs,
    onlyMetrics: input.onlyMetrics,
  })
  await assertSound(tab)
  const requests = readNetwork(run.log)
  const medidas = visitMetrics(run.report, requests)
  const problem = visitProblem(run.report, requests, expected, medidas.dados_prontos_ms)
  if (problem) throw new Error(`Visita ${numero} (${kind}): ${problem}. Nada foi gravado`)
  const ready = medidas.dados_prontos_ms!
  return {
    visit: {
      tipo: kind,
      numero,
      url: run.report.finalDisplayedUrl,
      medidas,
      divisao: splitTime(ready, requests, mainTasks(run.report)),
      chamadas: apiCalls(requests),
    },
    run,
    requests,
    shifts: await readShifts(tab.page),
  }
}

const hasLongTask = (visits: readonly MeasuredVisit[]) =>
  visits.some((item) =>
    rows<{ duration: number }>(item.run.report, 'long-tasks').some(
      (task) => task.duration >= PROFILE_TASK_MS,
    ),
  )

/** The profiler costs time, so its visit is never one of the measured ones. */
async function profiledVisit(tab: Tab, input: RoundInput): Promise<TraceEvent[]> {
  await clearCache(tab)
  const url = new URL(input.path, input.environment.origem).href
  const { profile, timeoutMs } = input
  const run = await audit(tab, url, { profile, timeoutMs, cpuProfile: true })
  await assertSound(tab)
  return run.trace
}

/** One Chrome, one login: each visit is measured with an empty cache and then again warm. */
export async function measureRound(input: RoundInput): Promise<Round> {
  const tab = await openTab(input)
  try {
    await assertSound(tab)
    const visits: MeasuredVisit[] = []
    for (let number = 1; number <= (input.warmup ?? 0); number++)
      for (const kind of ['primeira', 'retorno'] as const)
        await measureVisit(tab, input, kind, number)
    for (let number = 1; number <= input.visits; number++)
      for (const kind of ['primeira', 'retorno'] as const)
        visits.push(await measureVisit(tab, input, kind, number))
    const profile =
      input.profileCpu && hasLongTask(visits) ? await profiledVisit(tab, input) : undefined
    return { visits, browser: tab.chrome.name, blocked: [...tab.guard.blocked], profile }
  } catch (error) {
    // What the guard saw explains a failed visit better than the timeout it caused.
    const [problem] = tab.guard.problems
    throw problem ? new Error(problem + '. Nada foi gravado', { cause: error }) : error
  } finally {
    await tab.close()
  }
}
