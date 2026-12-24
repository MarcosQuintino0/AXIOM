import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { PerformanceVersion } from '../../../../contracts/performance.js'
import type { MedidaDeTela } from '../../../../contracts/screen-measure.js'
import { now } from '../../../../core/shared/clock.js'
import { secretValues, startServer } from '../../../../tools/performance/server.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { checkId, withServer } from '../../shared/versions.js'
import { type ScreenEnvironment, screenEnvironment } from '../environment.js'
import { assertIdle, assertSameBackend } from '../index.js'
import { PROFILES } from '../profile.js'
import { expandScript, type MeasureScript, parseMeasureScript } from '../script.js'
import { findLeads, type Lead } from './causes.js'
import { assertLocalVersion } from './local-only.js'
import { describeMeasure, renderCauses } from './render.js'
import { measureRound, type Round, type RoundInput } from './round.js'
import { deepMask, store } from './store.js'
import { summarize, typicalVisit } from './summary.js'

export const DEFAULT_VISITS = 5
const MAX_VISITS = 10
const DEFAULT_API_VERSION = 'original'
const TIMEOUT_MS = 45_000

export interface MeasureRequest {
  script: unknown
  versao: string
  versaoApi?: string | undefined
  id?: string | undefined
  /** Visits of each kind; 5 when absent. */
  visits?: number | undefined
}

/** The browser step, replaceable in tests. */
export type MeasureRound = (input: RoundInput) => Promise<Round>

interface Plan {
  script: MeasureScript
  environment: ScreenEnvironment
  id: string
  folder: string
  versaoApi: string | null
  secrets: string[]
  round: RoundInput
}

function declared(
  versions: Record<string, PerformanceVersion>,
  name: string,
  label: string,
): PerformanceVersion {
  const version = Object.hasOwn(versions, name) ? versions[name] : undefined
  if (!version)
    throw new Error(
      `Versão "${name}" não está em ${label}. Declaradas: ${Object.keys(versions).join(', ') || 'nenhuma'}.`,
    )
  return version
}

/** Only a local environment is measured: repeated visits never leave this machine. */
function localEnvironment(loaded: LoadedScreenMission, versao: string): ScreenEnvironment {
  const { mission } = loaded
  const name = mission.frontend.ambiente
  assertLocalVersion(
    'frontend.versoes.' + versao,
    declared(mission.frontend.versoes, versao, 'frontend.versoes'),
  )
  const environment = screenEnvironment(mission, name, versao)
  if (!environment.local)
    throw new Error(
      `medir-tela só mede ambiente local (127.0.0.1 ou localhost). "${name}" está fora desta máquina.`,
    )
  return environment
}

/** Backend version started with the screen; null when the mission has no `api` block. */
function apiVersion(loaded: LoadedScreenMission, asked: string | undefined): string | null {
  const { api, versoes } = loaded.mission
  if (!api) {
    if (asked) throw new Error('--versao-api só vale quando a missão tem o bloco "api"')
    return null
  }
  const name = asked ?? DEFAULT_API_VERSION
  assertLocalVersion('versoes.' + name, declared(versoes, name, 'versoes'))
  return name
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)

function identify(request: MeasureRequest, script: MeasureScript): string {
  const slug = script.nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return checkId(request.id ?? `${slug.slice(0, 40)}-${request.versao}-${stamp()}`)
}

function plan(loaded: LoadedScreenMission, request: MeasureRequest): Plan {
  const environment = localEnvironment(loaded, request.versao)
  const script = parseMeasureScript(request.script)
  const visits = request.visits ?? DEFAULT_VISITS
  if (!Number.isInteger(visits) || visits < 1 || visits > MAX_VISITS)
    throw new Error(`--visitas precisa ser um número inteiro de 1 a ${MAX_VISITS}`)
  const id = identify(request, script)
  const folder = join(loaded.dir, 'medidas-de-tela', id)
  if (existsSync(folder))
    throw new Error(`Já existe uma medida com o identificador "${id}". Use outro --id.`)
  const { steps, secrets } = expandScript(script, process.env)
  const api = loaded.mission.api?.endereco
  return {
    script,
    environment,
    id,
    folder,
    versaoApi: apiVersion(loaded, request.versaoApi),
    secrets,
    round: {
      environment,
      ...(api ? { api } : {}),
      steps,
      ready: script.pronto,
      timeoutMs: TIMEOUT_MS,
      path: script.caminho,
      profile: script.perfil,
      visits,
    },
  }
}

/** The page the server must answer to be ready: the login page, or the root. */
function healthPage(origin: string, script: MeasureScript): string {
  const open = script.entrar.find((step) => 'abrir' in step)
  return new URL(open && 'abrir' in open ? open.abrir : '/', origin).href
}

/** Run the task while the frontend version is up; the process tree is always stopped. */
async function withFrontend<T>(
  loaded: LoadedScreenMission,
  { environment, script, id }: Plan,
  versao: string,
  task: () => Promise<T>,
): Promise<T> {
  const version = loaded.mission.frontend.versoes[versao]!
  const env = { ...process.env, ...version.ambiente }
  const server = await startServer({
    folder: resolve(loaded.cwd, version.pasta),
    command: version.comando,
    env,
    healthUrl: healthPage(environment.origem, script),
    logFile: join(loaded.dir, 'medidas-de-tela', id + '.frontend.log'),
    secrets: secretValues(env, loaded.mission.segredos_k6),
  }).catch((error: unknown) => {
    throw new Error(
      `A versão "${versao}" do frontend não subiu: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  })
  try {
    return await task()
  } finally {
    await server.stop()
  }
}

/** Data calls of every visit, without static files, to confirm which backend answered them. */
const proxiedCalls = (round: Round) =>
  round.visits
    .flatMap((item) => item.requests)
    .filter((request) => request.type === 'XHR' || request.type === 'Fetch')
    .filter((request) => !/\.\w{1,5}$/.test(new URL(request.url).pathname))
    .map((request) => ({ endereco: request.url }))

async function withBackend(
  loaded: LoadedScreenMission,
  planned: Plan,
  task: () => Promise<Round>,
): Promise<Round> {
  const { api } = loaded.mission
  if (!api || !planned.versaoApi) return task()
  await assertIdle(api)
  const log = join(loaded.dir, 'medidas-de-tela', planned.id + '.servidor.log')
  const startable = { cwd: loaded.cwd, mission: { ...loaded.mission, api } }
  const round = await withServer(startable, planned.versaoApi, log, task)
  // With the backend stopped, a proxy of the frontend must fail: an answer is another backend.
  const { environment, script } = planned
  await assertSameBackend(
    { api: api.endereco, environment, script: { caminho: script.caminho } },
    { visitas: proxiedCalls(round) },
  )
  return round
}

function buildRecord(
  planned: Plan,
  request: MeasureRequest,
  round: Round,
  at: string,
): MedidaDeTela {
  return {
    formato: 'performance-medida-tela-v1',
    id: planned.id,
    nome: planned.script.nome,
    ambiente: planned.environment.nome,
    versao: request.versao,
    versao_api: planned.versaoApi,
    perfil: planned.script.perfil,
    condicoes: PROFILES[planned.script.perfil],
    inicio: at,
    navegador: round.browser,
    ...summarize(round.visits),
    bloqueadas: round.blocked,
  }
}

function leadsOf(record: MedidaDeTela, round: Round): { leads: Lead[]; mapped: boolean } {
  const typical = typicalVisit(round.visits, 'primeira')
  const leads = findLeads({
    report: typical.run.report,
    requests: typical.requests,
    calls: typical.visit.chamadas,
    maps: typical.run.maps,
    images: typical.run.images,
    kbps: record.condicoes.download_kbps,
  })
  return { leads, mapped: typical.run.maps.some((item) => item.map?.sources?.length) }
}

export interface MeasureResult {
  record: MedidaDeTela
  folder: string
  text: string
}

/** Start the versions, measure the screen and write the evidence folder. */
export async function measureScreen(
  loaded: LoadedScreenMission,
  request: MeasureRequest,
  measure: MeasureRound = measureRound,
): Promise<MeasureResult> {
  const planned = plan(loaded, request)
  mkdirSync(join(loaded.dir, 'medidas-de-tela'), { recursive: true })
  const at = now()
  const round = await withFrontend(loaded, planned, request.versao, () =>
    withBackend(loaded, planned, () => measure(planned.round)),
  )
  const built = buildRecord(planned, request, round, at)
  const record = deepMask(built, planned.secrets)
  const { leads, mapped } = leadsOf(built, round)
  const shown = deepMask(leads, planned.secrets)
  store({
    folder: planned.folder,
    record,
    causes: renderCauses(record, shown, mapped),
    visits: round.visits,
    secrets: planned.secrets,
  })
  return { record, folder: planned.folder, text: describeMeasure(record, shown, planned.folder) }
}
