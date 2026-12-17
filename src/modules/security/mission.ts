import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve } from 'node:path'

import { parseMission, type SecurityMission } from '../../contracts/security.js'
import { assertMission, normalizeUrl, ScopeError } from './scope.js'

export interface LoadedMission {
  mission: SecurityMission
  /** Absolute path of the mission file. */
  file: string
  /** Absolute source folders or files. */
  sources: string[]
  /** Folder that receives every artifact of the mission. */
  dir: string
  cwd: string
}

/** Folder name safe on every platform, derived from the target name. */
function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'missao'
  )
}

/** Read JSON from disk. A byte-order mark is accepted because Windows editors add one. */
export function readJsonFile(path: string): unknown {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    return data
  } catch (error) {
    throw new Error('Não foi possível ler o JSON ' + path, { cause: error })
  }
}

/** Write JSON with a trailing newline, creating the folder when needed. */
export function writeJsonFile(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

const SENSITIVE_DIRECTORY = /(?:^|[\\/])\.(?:ssh|aws|gnupg|kube|docker|config)(?:[\\/]|$)/

function inside(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

function folderProblems(dir: string, sources: readonly string[], cwd: string): string[] {
  const problems: string[] = []
  if (!inside(cwd, dir)) problems.push('evidencias deve ficar dentro da pasta de trabalho: ' + dir)
  if (dir === cwd)
    problems.push('evidencias deve ser uma subpasta, nunca a própria pasta de trabalho')
  for (const source of sources) {
    if (SENSITIVE_DIRECTORY.test(source)) problems.push('fonte em pasta de credenciais: ' + source)
    if (source === parse(source).root || inside(source, homedir()))
      problems.push('fonte ampla demais (raiz ou pasta pessoal): ' + source)
    if (inside(source, dir)) problems.push('evidencias não pode ficar dentro da fonte: ' + dir)
  }
  return problems
}

/** Load, validate and authorize a mission. Nothing runs when this throws. */
export function loadMission(path: string, cwd = process.cwd(), now = new Date()): LoadedMission {
  const file = resolve(cwd, path)
  if (!existsSync(file)) throw new ScopeError(['arquivo de missão não encontrado: ' + path])
  const parsed = parseMission(readJsonFile(file))
  const mission = {
    ...parsed,
    urls: parsed.urls.map(normalizeUrl),
    urls_container: parsed.urls_container?.map(normalizeUrl),
  }
  assertMission(mission, now)
  const sources = mission.fontes.map((entry) => resolve(cwd, entry))
  const missing = sources.filter((entry) => !existsSync(entry))
  if (missing.length) throw new ScopeError(['fonte inexistente: ' + missing.join(', ')])
  const dir = resolve(cwd, mission.evidencias ?? join('.qa', 'seguranca', slug(mission.alvo.nome)))
  const folders = [...folderProblems(dir, sources, cwd)]
  if (folders.length) throw new ScopeError(folders)
  mkdirSync(dir, { recursive: true })
  return { mission, file, sources, dir, cwd }
}
