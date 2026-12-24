import { resolve } from 'node:path'

import type { PerformanceVersion } from '../../../../contracts/performance.js'
import { secretValues, startServer } from '../../../../tools/performance/server.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { type ScreenEnvironment, screenEnvironment } from '../environment.js'
import type { MeasureScript } from '../script.js'
import { assertLocalVersion } from './local-only.js'
import type { Round } from './round.js'

const DEFAULT_API_VERSION = 'original'

/** A version that must be declared in the mission; refuses the name otherwise. */
export function declared(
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
export function localEnvironment(loaded: LoadedScreenMission, versao: string): ScreenEnvironment {
  const { mission } = loaded
  const name = mission.frontend.ambiente
  assertLocalVersion(
    'frontend.versoes.' + versao,
    declared(mission.frontend.versoes, versao, 'frontend.versoes'),
  )
  const environment = screenEnvironment(mission, name, versao)
  if (!environment.local)
    throw new Error(
      `A medida de tela só abre ambiente local (127.0.0.1 ou localhost). "${name}" está fora desta máquina.`,
    )
  return environment
}

/** Backend version started with the screen; null when the mission has no `api` block. */
export function apiVersion(loaded: LoadedScreenMission, asked: string | undefined): string | null {
  const { api, versoes } = loaded.mission
  if (!api) {
    if (asked) throw new Error('--versao-api só vale quando a missão tem o bloco "api"')
    return null
  }
  const name = asked ?? DEFAULT_API_VERSION
  assertLocalVersion('versoes.' + name, declared(versoes, name, 'versoes'))
  return name
}

/** The page the server must answer to be ready: the login page, or the root. */
function healthPage(origin: string, script: MeasureScript): string {
  const open = script.entrar.find((step) => 'abrir' in step)
  return new URL(open && 'abrir' in open ? open.abrir : '/', origin).href
}

/** Where a frontend version is served and where its output goes. */
export interface FrontendRun {
  environment: ScreenEnvironment
  script: MeasureScript
  versao: string
  logFile: string
}

/** Run the task while the frontend version is up; the process tree is always stopped. */
export async function withFrontend<T>(
  loaded: LoadedScreenMission,
  { environment, script, versao, logFile }: FrontendRun,
  task: () => Promise<T>,
): Promise<T> {
  const version = loaded.mission.frontend.versoes[versao]!
  const env = { ...process.env, ...version.ambiente }
  const server = await startServer({
    folder: resolve(loaded.cwd, version.pasta),
    command: version.comando,
    env,
    healthUrl: healthPage(environment.origem, script),
    logFile,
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
export const proxiedCalls = (round: Round) =>
  round.visits
    .flatMap((item) => item.requests)
    .filter((request) => request.type === 'XHR' || request.type === 'Fetch')
    .filter((request) => !/\.\w{1,5}$/.test(new URL(request.url).pathname))
    .map((request) => ({ endereco: request.url }))
