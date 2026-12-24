import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { PerformanceVersion } from '../../../../contracts/performance.js'
import type { MedidaQueDecide } from '../../../../contracts/screen-compare.js'
import { medidasDeTela } from '../../../../contracts/screen-compare.js'
import type { TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { digest } from '../../../../core/shared/hash.js'
import { short, versionDigest } from '../../shared/fingerprint.js'
import { versionFolderProblems } from '../../shared/mission.js'
import type { LoadedScreenMission } from '../../shared/screen-mission.js'
import { listFiles } from '../../shared/tree.js'
import { checkId } from '../../shared/versions.js'
import type { ScreenEnvironment } from '../environment.js'
import { apiVersion, localEnvironment } from '../measure/serve.js'
import { PROFILES } from '../profile.js'
import { expandScript, type MeasureScript, parseMeasureScript, type Step } from '../script.js'
import { frontendChange } from './change.js'

export const DEFAULT_PAIRS = 5
export const DEFAULT_VISITS = 5
export const STABILITY_ROUNDS = 2
const MAX_VISITS = 10
const MAX_PAIRS = 20

export interface CompareRequest {
  script: unknown
  original: string
  alterada: string
  medida: string
  visita?: string | undefined
  pares?: number | undefined
  visits?: number | undefined
  versaoApi?: string | undefined
  id: string
}

/** Everything decided before the first process starts. */
export interface Prepared {
  id: string
  folder: string
  script: MeasureScript
  steps: Step[]
  secrets: string[]
  environment: ScreenEnvironment
  versaoApi: string | null
  original: string
  alterada: string
  medida: MedidaQueDecide
  visita: TipoDeVisita
  pares: number
  visits: number
  fingerprint: string
  /** Changes only when what the behaviour check reads changes. */
  behaviourKey: string
  /** Diff of the two frontend folders, masked. */
  change: string
  warnings: string[]
}

function chosenMeasure(text: string): MedidaQueDecide {
  const found = medidasDeTela.find((item) => item === text)
  if (!found) throw new Error(`--medida precisa ser uma de: ${medidasDeTela.join(', ')}`)
  return found
}

function chosenVisit(text = 'primeira'): TipoDeVisita {
  if (text !== 'primeira' && text !== 'retorno')
    throw new Error('--visita precisa ser "primeira" ou "retorno"')
  return text
}

function count(value: number, label: string, maximum: number): number {
  if (!Number.isInteger(value) || value < 1 || value > maximum)
    throw new Error(`${label} precisa ser um número inteiro de 1 a ${maximum}`)
  return value
}

const BUILDS = ['dist', 'build', 'out']

/** Folders named by the environment of a version, such as the build a static server delivers. */
function namedFolders(folder: string, version: PerformanceVersion): string[] {
  return Object.values(version.ambiente ?? {})
    .map((value) => resolve(folder, value))
    .filter((path) => existsSync(path) && statSync(path).isDirectory())
}

const contents = (folder: string) =>
  listFiles(folder, { skip: ['logs'], isSource: () => true }).map((file) => join(folder, file))

function newest(files: readonly string[]): number {
  return files.reduce((latest, file) => Math.max(latest, statSync(file).mtimeMs), 0)
}

/** A build older than a source may not contain the change being measured. */
function staleBuild(loaded: LoadedScreenMission, name: string): string[] {
  const version = loaded.mission.frontend.versoes[name]!
  const folder = resolve(loaded.cwd, version.pasta)
  const builds = [...namedFolders(folder, version), ...BUILDS.map((item) => join(folder, item))]
  const served = builds.find((path) => existsSync(path))
  const sources = join(folder, 'src')
  if (!served || !existsSync(sources)) return []
  return newest(contents(sources)) > newest(contents(served))
    ? [
        `em "${name}", o pacote publicado é mais antigo que alguma fonte. Gere de novo se a mudança não estiver nele.`,
      ]
    : []
}

/** Declaration, command files, served folder and sources of one frontend version. */
function frontendDigest(loaded: LoadedScreenMission, name: string): unknown[] {
  const version = loaded.mission.frontend.versoes[name]!
  const folder = resolve(loaded.cwd, version.pasta)
  const view = { cwd: loaded.cwd, mission: { versoes: loaded.mission.frontend.versoes } }
  const served = namedFolders(folder, version).map((path) =>
    contents(path).map((file) => digest(readFileSync(file))),
  )
  return [versionDigest(view, name), served]
}

type Plan = Omit<Prepared, 'fingerprint' | 'behaviourKey'>

/** Versions, addresses and script: the numbers asked for do not change what the screen does. */
function behaviourKeyOf(loaded: LoadedScreenMission, plan: Plan): string {
  return short([
    frontendDigest(loaded, plan.original),
    frontendDigest(loaded, plan.alterada),
    plan.versaoApi
      ? versionDigest({ cwd: loaded.cwd, mission: loaded.mission }, plan.versaoApi)
      : loaded.mission.api,
    plan.environment,
    plan.script,
  ])
}

function fingerprintOf(loaded: LoadedScreenMission, plan: Plan) {
  const { script, versaoApi, original, alterada } = plan
  return short([
    frontendDigest(loaded, original),
    frontendDigest(loaded, alterada),
    versaoApi
      ? versionDigest({ cwd: loaded.cwd, mission: loaded.mission }, versaoApi)
      : loaded.mission.api,
    plan.environment,
    script,
    PROFILES[script.perfil],
    [original, alterada, versaoApi, plan.medida, plan.visita, plan.pares, plan.visits],
    digest(plan.change),
  ])
}

/** Refuses versions that are unknown, equal or not a disposable copy. */
function checkVersions(loaded: LoadedScreenMission, original: string, alterada: string) {
  if (original === alterada)
    throw new Error('A versão original e a alterada precisam ser diferentes')
  const environment = localEnvironment(loaded, original)
  localEnvironment(loaded, alterada)
  const version = loaded.mission.frontend.versoes[alterada]!
  // Checked under a neutral name, so that the baseline name never skips the copy rules.
  const problems = versionFolderProblems(loaded, { copy: version }, 'frontend.versoes')
  if (alterada === 'original') problems.push('a versão alterada não pode ser a "original"')
  if (problems.length) throw new Error('Versão alterada recusada:\n- ' + problems.join('\n- '))
  return environment
}

function diffOf(
  loaded: LoadedScreenMission,
  { original, alterada }: CompareRequest,
  warn: (message: string) => void,
): string {
  const { mission } = loaded
  return frontendChange(
    {
      cwd: loaded.cwd,
      dir: loaded.dir,
      mission: {
        versoes: mission.frontend.versoes,
        ...(mission.segredos_k6 ? { segredos_k6: mission.segredos_k6 } : {}),
      },
    },
    original,
    alterada,
    warn,
  )
}

/** Everything that can refuse a comparison without starting anything. */
export function prepareComparison(loaded: LoadedScreenMission, request: CompareRequest): Prepared {
  const id = checkId(request.id)
  const medida = chosenMeasure(request.medida)
  const visita = chosenVisit(request.visita)
  const pares = count(request.pares ?? DEFAULT_PAIRS, '--pares', MAX_PAIRS)
  const visits = count(request.visits ?? DEFAULT_VISITS, '--visitas', MAX_VISITS)
  const { original, alterada } = request
  const environment = checkVersions(loaded, original, alterada)
  const script = parseMeasureScript(request.script)
  const { steps, secrets } = expandScript(script, process.env)
  const warnings: string[] = []
  const change = diffOf(loaded, request, (message) => warnings.push(message))
  const plan = {
    id,
    folder: join(loaded.dir, 'comparacoes-de-tela', id),
    script,
    steps,
    secrets,
    environment,
    versaoApi: apiVersion(loaded, request.versaoApi),
    original,
    alterada,
    medida,
    visita,
    pares,
    visits,
    change,
    warnings: [...[original, alterada].flatMap((name) => staleBuild(loaded, name)), ...warnings],
  }
  return {
    ...plan,
    fingerprint: fingerprintOf(loaded, plan),
    behaviourKey: behaviourKeyOf(loaded, plan),
  }
}
