import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Tela } from '../../../contracts/performance.js'
import { save } from '../../../core/persistence/json.js'
import { now } from '../../../core/shared/clock.js'
import { request as get, responds } from '../../../tools/performance/http.js'
import { healthUrl, type LoadedPerformanceMission } from '../shared/mission.js'
import { checkId, withServer } from '../shared/versions.js'
import { type Capture, type CaptureInput, captureScreen } from './capture.js'
import { REMOTE_GAP_MS, REMOTE_MAX_VISITS, screenEnvironment } from './environment.js'
import { maskText } from './privacy.js'
import { expandScript, parseScreenScript, type ScreenScript } from './script.js'

export interface ScreenRequest {
  script: unknown
  ambiente: string
  versao?: string | undefined
  id: string
}

/** Steps that touch containers, processes and browsers, replaceable in tests. */
export interface ScreenDeps {
  /** Refuses to start a version that is not safe to load; the caller owns that rule. */
  assertSafe: (loaded: LoadedPerformanceMission, versions: readonly string[]) => void
  serve: typeof withServer
  capture: (input: CaptureInput) => Promise<Capture>
}

/** Real server and browser steps; the safety check comes from the module entry point. */
export const SCREEN_STEPS: Omit<ScreenDeps, 'assertSafe'> = {
  serve: withServer,
  capture: captureScreen,
}

export interface ScreenResult {
  tela: Tela
  /** Folder with tela.json and the two pictures. */
  pasta: string
  /** Writes and sockets the browser refused. */
  bloqueadas: string[]
}

function captureInput(
  loaded: LoadedPerformanceMission,
  request: ScreenRequest,
  script: ScreenScript,
): CaptureInput {
  const environment = screenEnvironment(loaded.mission, request.ambiente, request.versao)
  if (!environment.local && script.visitas > REMOTE_MAX_VISITS)
    throw new Error(`Fora desta máquina são no máximo ${REMOTE_MAX_VISITS} visitas`)
  return {
    environment,
    script,
    ...expandScript(script, process.env),
    ...(environment.local ? { api: loaded.mission.api.endereco } : {}),
    prefix: new URL(loaded.mission.api.endereco).pathname,
    gapMs: environment.local ? 0 : REMOTE_GAP_MS,
  }
}

/** Restoring data under a running measurement would corrupt it, so this comes before anything. */
export async function assertIdle(api: LoadedPerformanceMission['mission']['api']): Promise<void> {
  for (const url of [api.endereco, healthUrl(api)])
    if (await responds(url))
      throw new Error(
        `Já existe um serviço respondendo em ${url} (uma medição em curso?). Nada foi restaurado nem ligado. Encerre-o ou espere.`,
      )
}

const timedOut = (error: unknown) =>
  error instanceof Error && error.cause instanceof Error && error.cause.name === 'TimeoutError'

/**
 * A call that did not go straight to the API address went through a proxy. With the version
 * stopped, the same call must fail; an answer means another backend is behind it.
 */
export async function assertSameBackend(
  input: Pick<CaptureInput, 'api' | 'environment'> & { script: { caminho: string } },
  taken: { visitas: readonly { endereco: string }[] },
): Promise<void> {
  const api = new URL(input.api!).origin
  const addresses = new Set(taken.visitas.map((visit) => visit.endereco))
  for (const address of [...addresses].filter((item) => new URL(item).origin !== api)) {
    const status = await get({ url: address, timeoutMs: 5_000 }).then(
      (response) => response.status,
      // A slow answer is still an answer: only a refused connection proves that nobody is there.
      (error: unknown) => (timedOut(error) ? ('demora' as const) : undefined),
    )
    if (status === 'demora')
      throw new Error(
        `Com a versão encerrada, ${new URL(address).origin} não recusou a chamada nem respondeu em 5 s: não deu para confirmar qual backend está atrás dele.`,
      )
    if (status !== undefined && status < 500)
      throw new Error(
        `O frontend está ligado a outro backend: com a versão encerrada, ${new URL(address).origin} ainda respondeu (status ${status}). Aponte o frontend para ${api}.`,
      )
    const { origem } = input.environment
    if (new URL(address).origin === origem && !(await responds(origem + input.script.caminho)))
      throw new Error('O frontend saiu do ar: não deu para conferir qual backend respondeu.')
  }
}

interface Target {
  input: CaptureInput
  versao: string | undefined
  /** Log file of the version the CLI starts for the capture. */
  log: string
}

async function capture(
  loaded: LoadedPerformanceMission,
  { input, versao, log }: Target,
  deps: ScreenDeps,
): Promise<Capture> {
  if (!input.environment.local || !versao) return deps.capture(input)
  await assertIdle(loaded.mission.api)
  deps.assertSafe(loaded, [versao])
  const taken = await deps.serve(loaded, versao, log, () => deps.capture(input))
  await assertSameBackend(input, taken)
  return taken
}

function record(request: ScreenRequest, input: CaptureInput, taken: Capture, inicio: string): Tela {
  const { mediana_ms, visita_da_imagem, navegador } = taken
  const masked = (text: string) => maskText(text, input.secrets)
  const visitas = taken.visitas.map((visit) => ({ ...visit, endereco: masked(visit.endereco) }))
  return {
    formato: 'performance-tela-v1',
    id: request.id,
    nome: masked(input.script.nome),
    ambiente: input.environment.nome,
    local: input.environment.local,
    versao: request.versao ?? null,
    api: masked(input.script.api),
    inicio,
    visitas,
    mediana_ms,
    navegador,
    imagens: { tela: `telas/${request.id}/tela.png`, rede: `telas/${request.id}/rede.png` },
    visita_da_imagem,
    ...(taken.marca ? { marca: taken.marca } : {}),
  }
}

/** Open the screen that uses an API and record its pictures and times as evidence. */
export async function runScreen(
  loaded: LoadedPerformanceMission,
  request: ScreenRequest,
  deps: ScreenDeps,
): Promise<ScreenResult> {
  const parent = join(loaded.dir, 'telas')
  const pasta = join(parent, checkId(request.id))
  if (existsSync(pasta))
    throw new Error(`Já existe uma tela com o identificador "${request.id}". Use outro --id.`)
  const input = captureInput(loaded, request, parseScreenScript(request.script))
  mkdirSync(parent, { recursive: true })
  const inicio = now()
  const log = join(parent, request.id + '.servidor.log')
  const taken = await capture(loaded, { input, versao: request.versao, log }, deps)
  const tela = record(request, input, taken, inicio)
  mkdirSync(pasta)
  writeFileSync(join(pasta, 'tela.png'), taken.tela)
  writeFileSync(join(pasta, 'rede.png'), taken.rede)
  save(join(pasta, 'tela.json'), tela)
  const bloqueadas = taken.bloqueadas.map((entry) => maskText(entry, input.secrets))
  return { tela, pasta, bloqueadas }
}

/** Plain summary of a recorded screen. */
export function describeScreen({ tela, pasta, bloqueadas }: ScreenResult): string {
  const times = tela.visitas.map((visit) => visit.tempo_ms)
  const failed = tela.visitas.filter((visit) => visit.status >= 300)
  return [
    `Tela ${tela.id} (${tela.nome}) no ambiente ${tela.ambiente}: ${tela.api}`,
    `Tempos no navegador: ${times.join(', ')} ms. Mediana ${tela.mediana_ms.toLocaleString('pt-BR')} ms; as imagens são da visita ${tela.visita_da_imagem + 1} (${times[tela.visita_da_imagem]} ms).`,
    ...(failed.length
      ? [`Atenção: ${failed.length} visita(s) com status ${failed[0]!.status}, fora de 2xx.`]
      : []),
    ...(bloqueadas.length ? ['Bloqueadas no navegador: ' + bloqueadas.join('; ')] : []),
    'Evidências em: ' + pasta,
  ].join('\n')
}
