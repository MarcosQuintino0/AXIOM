import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { MedidaDeTela } from '../../../../contracts/screen-measure.js'
import { now } from '../../../../core/shared/clock.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { checkId, withServer } from '../../shared/versions.js'
import type { ScreenEnvironment } from '../environment.js'
import { assertIdle, assertSameBackend } from '../index.js'
import { PROFILES } from '../profile.js'
import { expandScript, type MeasureScript, parseMeasureScript } from '../script.js'
import { findLeads, type Lead } from './causes.js'
import { describeMeasure, renderCauses } from './render.js'
import { measureRound, type Round, type RoundInput } from './round.js'
import { apiVersion, localEnvironment, proxiedCalls, withFrontend } from './serve.js'
import { intermittentShifts } from './shift-leads.js'
import { deepMask, store } from './store.js'
import { summarize, typicalVisit, UNKNOWN_BACKEND } from './summary.js'

export const DEFAULT_VISITS = 5
const MAX_VISITS = 10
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
      profileCpu: true,
    },
  }
}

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
    profile: round.profile,
    shifts: typical.shifts,
    report: typical.run.report,
    requests: typical.requests,
    calls: typical.visit.chamadas,
    maps: typical.run.maps,
    images: typical.run.images,
    kbps: record.condicoes.download_kbps,
  })
  const all = [...leads, ...intermittentShifts(round.visits)].sort((a, b) => b.impact - a.impact)
  return { leads: all, mapped: typical.run.maps.some((item) => item.map?.sources?.length) }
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
  const frontend = {
    environment: planned.environment,
    script: planned.script,
    versao: request.versao,
    logFile: join(loaded.dir, 'medidas-de-tela', planned.id + '.frontend.log'),
  }
  const round = await withFrontend(loaded, frontend, () =>
    withBackend(loaded, planned, () => measure(planned.round)),
  )
  const built = buildRecord(planned, request, round, at)
  if (!loaded.mission.api && built.mapa.chamadas.some((call) => call.tipo === 'dados'))
    built.avisos.push(UNKNOWN_BACKEND)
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
