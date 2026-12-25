import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'

import type { PerformanceMission } from '../../../contracts/performance.js'
import { read } from '../../../core/persistence/json.js'
import { isCalendarTime } from '../../../core/shared/calendar.js'
import { parsePerformanceMission } from './mission-schema.js'

export { parsePerformanceMission } from './mission-schema.js'

export interface LoadedPerformanceMission {
  mission: PerformanceMission
  /** Absolute path of the mission file. */
  file: string
  /** Folder that receives every artifact of the mission. */
  dir: string
  cwd: string
  /** Absolute read-only product sources. */
  sources: string[]
}

/** The version with this name is the read-only baseline; every other one is a disposable copy. */
export const BASELINE_VERSION = 'original'

/** Raised for every refusal, with all the reasons at once. */
export class PerformanceMissionError extends Error {
  constructor(readonly reasons: readonly string[]) {
    super('Missão de performance recusada:\n- ' + reasons.join('\n- '))
    this.name = 'PerformanceMissionError'
  }
}

/** True for an address that never leaves this machine. */
export function isLoopback(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    name === 'localhost' ||
    name.endsWith('.localhost') ||
    name === '::1' ||
    /^127(\.\d{1,3}){3}$/.test(name)
  )
}

/** Health URL of the mission: absolute, or a path relative to the API address. */
export function healthUrl(api: PerformanceMission['api']): string {
  return new URL(api.saude, api.endereco).toString()
}

function localUrlProblem(label: string, text: string, base?: string): string | undefined {
  try {
    const url = new URL(text, base)
    if (!/^https?:$/.test(url.protocol)) return `${label} precisa usar http ou https: ${text}`
    if (url.username || url.password) return `${label} não pode conter usuário ou senha`
    if (!isLoopback(url.hostname)) return `${label} precisa ser local (loopback): ${text}`
    return undefined
  } catch {
    return `${label} não é um endereço válido: ${text}`
  }
}

/** Real path when it exists, so links cannot hide a folder that sits inside a source. */
function canonical(path: string): string {
  if (existsSync(path)) return realpathSync(path)
  const parent = dirname(path)
  return parent === path ? path : join(canonical(parent), relative(parent, path))
}

/** True when `child` is `parent` or lives below it. */
function inside(parent: string, child: string): boolean {
  const path = relative(canonical(parent), canonical(child))
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

/** True when the folder belongs to a Git repository that has any remote. */
function hasGitRemote(folder: string): boolean {
  if (!existsSync(folder)) return false
  try {
    const remotes = execFileSync('git', ['-C', folder, 'remote'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15_000,
    })
    return remotes.trim() !== ''
  } catch {
    return false // Not inside a Git repository.
  }
}

/** Why the authorization window does not cover this moment. */
export function periodProblems(period: PerformanceMission['autorizacao'], now: Date): string[] {
  const { inicio, fim } = period
  if (!isCalendarTime(inicio) || !isCalendarTime(fim))
    return [
      'autorizacao.inicio e autorizacao.fim precisam ser datas ISO, como 2026-01-31T18:00:00Z',
    ]
  // A date without time authorizes the whole day.
  const end = Date.parse(fim.length === 10 ? fim + 'T23:59:59.999Z' : fim)
  if (end <= Date.parse(inicio)) return ['autorizacao.fim precisa ser depois do início']
  if (now.getTime() < Date.parse(inicio)) return ['a autorização ainda não começou: ' + inicio]
  if (now.getTime() > end) return ['a autorização venceu em ' + fim]
  return []
}

/** Sources that are missing, too broad or that would receive the results. */
export function sourceProblems(sources: readonly string[], dir: string): string[] {
  return sources.flatMap((source) => {
    const problems: string[] = []
    if (!existsSync(source)) problems.push('fonte inexistente: ' + source)
    if (source === parse(source).root || inside(source, homedir()))
      problems.push('fonte ampla demais (raiz ou pasta pessoal): ' + source)
    if (inside(source, dir))
      problems.push('a pasta de resultados não pode ficar dentro de uma fonte: ' + dir)
    return problems
  })
}

/** A changed version must be a disposable copy: outside the sources and with no Git remote. */
export function versionFolderProblems(
  loaded: Pick<LoadedPerformanceMission, 'cwd' | 'sources'>,
  versions: PerformanceMission['versoes'],
  path = 'versoes',
): string[] {
  return Object.entries(versions).flatMap(([name, version]) => {
    const folder = resolve(loaded.cwd, version.pasta)
    if (!existsSync(folder)) return [`${path}.${name}.pasta não existe: ${folder}`]
    if (name === BASELINE_VERSION) return []
    const problems: string[] = []
    if (loaded.sources.some((source) => inside(source, folder)))
      problems.push(`a versão alterada "${name}" precisa ficar em uma cópia fora das fontes`)
    if (hasGitRemote(folder))
      problems.push(`a versão alterada "${name}" está em um repositório com remoto Git: ${folder}`)
    return problems
  })
}

/** New k6 files inside the analysed product need the confirmation of the mission. */
export function k6FolderProblems(
  loaded: LoadedPerformanceMission,
  folder = loaded.mission.pasta_k6,
): string[] {
  const { pasta_k6_dentro_do_produto: confirmed } = loaded.mission
  const target = resolve(loaded.cwd, folder)
  if (confirmed === true || !loaded.sources.some((source) => inside(source, target))) return []
  return [
    'pasta_k6 fica dentro do produto analisado. Informe outra pasta ou confirme com pasta_k6_dentro_do_produto: true',
  ]
}

/** The API address and health URL must stay on this machine. */
export function addressProblems(api: PerformanceMission['api']): string[] {
  return [
    localUrlProblem('api.endereco', api.endereco),
    localUrlProblem('api.saude', api.saude, api.endereco),
  ].filter((entry): entry is string => entry !== undefined)
}

/** Folder name safe on every platform, derived from the product name. */
export function slug(text: string): string {
  const name = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return name || 'produto'
}

/** Load, validate and authorize a mission without writing anything. */
export function inspectPerformanceMission(
  path: string,
  cwd = process.cwd(),
  now = new Date(),
): LoadedPerformanceMission {
  const file = resolve(cwd, path)
  if (!existsSync(file))
    throw new PerformanceMissionError(['arquivo de missão não encontrado: ' + path])
  let data: unknown
  try {
    data = read(file)
  } catch {
    throw new PerformanceMissionError(['o arquivo de missão não é um JSON válido: ' + path])
  }
  const { mission, problems } = parsePerformanceMission(data)
  if (!mission) throw new PerformanceMissionError(problems)
  const loaded: LoadedPerformanceMission = {
    mission,
    file,
    cwd,
    dir: resolve(cwd, '.qa', 'performance', slug(mission.produto)),
    sources: mission.fontes.map((entry) => resolve(cwd, entry)),
  }
  const reasons = [
    ...periodProblems(mission.autorizacao, now),
    ...addressProblems(mission.api),
    ...sourceProblems(loaded.sources, loaded.dir),
    ...versionFolderProblems(loaded, loaded.mission.versoes),
    ...k6FolderProblems(loaded),
  ]
  if (reasons.length) throw new PerformanceMissionError(reasons)
  return loaded
}

/** Inspect a mission and create its results folder. Nothing runs when this throws. */
export function loadPerformanceMission(
  path: string,
  cwd = process.cwd(),
  now = new Date(),
): LoadedPerformanceMission {
  const loaded = inspectPerformanceMission(path, cwd, now)
  mkdirSync(loaded.dir, { recursive: true })
  return loaded
}
