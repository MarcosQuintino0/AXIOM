import type {
  PerfilDeTela,
  TipoDeVisita,
  VisitaMedida,
} from '../../../../contracts/screen-measure.js'
import { audit, clearCache, type Run } from './audit.js'
import { apiCalls, mainDocument } from './calls.js'
import { mainTasks, type Report, visitMetrics } from './metrics.js'
import { type NetRequest, readNetwork } from './netlog.js'
import { splitTime } from './split.js'
import { openTab, type Tab, type TabInput } from './tab.js'

export interface RoundInput extends TabInput {
  path: string
  profile: PerfilDeTela
  visits: number
}

/** A visit that passed every check, with what the causes are read from. */
export interface MeasuredVisit {
  visit: VisitaMedida
  run: Run
  requests: NetRequest[]
}

export interface Round {
  visits: MeasuredVisit[]
  browser: string
  blocked: string[]
}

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
  const run = await audit(tab, expected.href, input.profile, input.timeoutMs)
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
  }
}

/** One Chrome, one login: each visit is measured with an empty cache and then again warm. */
export async function measureRound(input: RoundInput): Promise<Round> {
  const tab = await openTab(input)
  try {
    await assertSound(tab)
    const visits: MeasuredVisit[] = []
    for (let number = 1; number <= input.visits; number++)
      for (const kind of ['primeira', 'retorno'] as const)
        visits.push(await measureVisit(tab, input, kind, number))
    return { visits, browser: tab.chrome.name, blocked: [...tab.guard.blocked] }
  } catch (error) {
    // What the guard saw explains a failed visit better than the timeout it caused.
    const [problem] = tab.guard.problems
    throw problem ? new Error(problem + '. Nada foi gravado', { cause: error }) : error
  } finally {
    await tab.close()
  }
}
