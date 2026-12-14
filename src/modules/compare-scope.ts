import type { RunContext, Mission } from '../core/types.js'
import { isRecord } from '../tools/browser-values.js'
import type { PropertyPath } from './planning-types.js'

/** A validated comparison plan step. */
export interface ComparisonStep extends Record<string, unknown> {
  action: string
  saveAs?: string | undefined
}

export interface ComparisonTarget {
  version: string
  url: string
  databasePath?: unknown
}

/** Distinct authorized versions compared against the same route. */
export interface ComparisonTargets {
  baseline: ComparisonTarget
  candidate: ComparisonTarget
}

/** One browser viewport used for both versions. */
export interface ComparisonViewport {
  id: string
  width?: number
  height?: number
}

/** A projection used to confirm the version served by the application. */
export interface VersionCheck {
  url: string
  path: PropertyPath
}

/** Expected value captured while checking a fixture precondition. */
export interface ComparisonPrecondition {
  step: number
  path?: PropertyPath | undefined
  equals: unknown
}

/** Digest of an evidence file stored relative to the comparison directory. */
export interface ArtifactReceipt {
  path: string
  hash: string
  bytes: number
}
import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { safeRelative, scopedPath } from '../context/safety.js'
import { requireThat as check } from '../core/store.js'
import { loopbackUrl, validateFixture } from './lifecycle-regression.js'
import { maxScreenshotPixels } from '../tools/visual-diff.js'

/** Checks an input object against the allowed keys for its scope. */
export function checkShape(
  value: unknown,
  fields: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  check(
    isRecord(value) &&
      !Array.isArray(value) &&
      Object.keys(value).every((key) => fields.includes(key)),
    `Campos inválidos em ${label}`,
  )
}

/** Validates and trims synthetic text stored in comparison evidence. */
export function checkText(value: unknown, label: string, max = 4000) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    `Preencha ${label} (até ${max} caracteres)`,
  )
  validateFixture(value)
  return value.trim()
}

const route = (url: URL) => url.pathname + url.search + url.hash
const viewportId = /^[a-z0-9][a-z0-9-]{0,31}$/i
const knownActions = new Set([
  'inspect',
  'session',
  'clock',
  'viewport',
  'geometry',
  'offline',
  'network',
  'networkWait',
  'networkRelease',
  'navigate',
  'reload',
  'click',
  'fill',
  'select',
  'check',
  'press',
  'wait',
  'text',
  'snapshot',
  'controls',
  'cells',
  'assert',
  'api',
  'database',
  'download',
])
const urlActions = new Set(['navigate', 'api', 'network'])

function allowedRoute(value: unknown, baseline: URL) {
  check(
    typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\\\s]/.test(value),
    'Use uma rota local válida',
  )
  const url = loopbackUrl(new URL(value, baseline).href)
  check(url.origin === baseline.origin, 'Rota fora da origem de referência registrada')
  return url
}

/** Validates comparison actions without executing any step. */
export function validateCompareSteps(
  steps: unknown,
  baseline: URL,
): asserts steps is ComparisonStep[] {
  check(
    Array.isArray(steps) && steps.length > 0 && steps.length <= 100,
    'Informe de 1 a 100 passos declarativos',
  )
  validateFixture(steps)
  for (const step of steps) {
    check(
      isRecord(step) && typeof step.action === 'string' && knownActions.has(step.action),
      'Ação de comparação inexistente',
    )
    check(
      !Object.hasOwn(step, 'saveAs') ||
        (typeof step.saveAs === 'string' &&
          step.saveAs.length <= 100 &&
          !step.saveAs.startsWith('qaCompare')),
      'Nome de observação inválido ou reservado',
    )
    if (urlActions.has(step.action)) allowedRoute(step.url, baseline)
    if (step.action === 'fill') {
      check(
        !/password|passwd|secret|token|credential|authorization/i.test(
          JSON.stringify(step.target ?? ''),
        ),
        'Use somente campos de uma massa sintética',
      )
    }
  }
}

/** Resolves the baseline and the single matching authorized candidate. */
export function comparisonTargets(mission: Mission, candidate: unknown): ComparisonTargets {
  checkShape(candidate, ['version', 'url'], 'candidate')
  const originalVersion = checkText(mission.version, 'mission.version', 180)
  const candidateVersion = checkText(candidate.version, 'candidate.version', 180)
  check(
    originalVersion !== candidateVersion &&
      originalVersion !== 'não verificada' &&
      candidateVersion !== 'não verificada',
    'Use versões registradas e distintas',
  )
  const baselineUrl = loopbackUrl(mission.url)
  const candidateUrl = loopbackUrl(candidate.url)
  check(
    baselineUrl.origin !== candidateUrl.origin && route(baselineUrl) === route(candidateUrl),
    'Use origens locais distintas com a mesma rota, parâmetros e fragmento',
  )
  const comparison: unknown = mission.comparison
  const targets = isRecord(comparison) ? comparison.targets : undefined
  check(
    Array.isArray(targets) && targets.length > 0 && targets.length <= 20,
    'Registre os alvos autorizados em mission.comparison.targets',
  )
  const matching = targets.filter(
    (item) =>
      isRecord(item) &&
      item.version === candidateVersion &&
      typeof item.url === 'string' &&
      loopbackUrl(item.url).href === candidateUrl.href,
  )
  check(matching.length === 1, 'A candidata exige uma autorização única de versão e URL na missão')
  const [match] = matching
  checkShape(match, ['version', 'url', 'databasePath'], 'mission.comparison.targets')
  const database: unknown = mission.database
  return {
    baseline: {
      version: originalVersion,
      url: baselineUrl.href,
      databasePath: isRecord(database) ? database.path : undefined,
    },
    candidate: {
      version: candidateVersion,
      url: candidateUrl.href,
      databasePath: match.databasePath,
    },
  }
}

/** Confirms that the versions use separate authorized SQLite files. */
export async function comparisonDatabases(
  ctx: RunContext,
  targets: ComparisonTargets,
  usesDatabase: boolean,
): Promise<Partial<Record<keyof ComparisonTargets, string>>> {
  if (!usesDatabase) return {}
  check(ctx.mission.database?.tables, 'Leitura de banco não autorizada na missão')
  async function inspect({ databasePath }: ComparisonTarget) {
    const relative = typeof databasePath === 'string' ? safeRelative(databasePath) : undefined
    check(
      relative && !relative.toLowerCase().startsWith('.qa/'),
      'Informe um SQLite autorizado dentro da missão para cada versão',
    )
    const file = await scopedPath(ctx.root, relative)
    const stat = await lstat(file, { bigint: true })
    check(
      stat.isFile() && stat.size <= 128n * 1024n * 1024n,
      'Use um arquivo SQLite existente de até 128 MiB',
    )
    return { relative, stat }
  }
  const [base, candidate] = await Promise.all([
    inspect(targets.baseline),
    inspect(targets.candidate),
  ])
  check(
    base.relative.toLowerCase() !== candidate.relative.toLowerCase() &&
      (base.stat.dev !== candidate.stat.dev || base.stat.ino !== candidate.stat.ino),
    'Cada versão exige seu próprio arquivo SQLite sintético',
  )
  return { baseline: base.relative, candidate: candidate.relative }
}

/** Validates viewport dimensions and conflicts with plan-controlled dimensions. */
export function comparisonViewports(input: unknown, steps: ComparisonStep[]): ComparisonViewport[] {
  if (input === undefined) return [{ id: 'default' }]
  check(Array.isArray(input) && input.length >= 1 && input.length <= 4, 'Use de 1 a 4 viewports')
  check(
    !steps.some(
      (s) =>
        s.action === 'viewport' ||
        (s.action === 'session' && (s.width !== undefined || s.height !== undefined)),
    ),
    'Escolha as dimensões nos viewports ou nos passos do plano',
  )
  const ids = new Set<string>()
  return input.map((view) => {
    checkShape(view, ['id', 'width', 'height'], 'viewport')
    const { id, width, height } = view
    check(
      typeof id === 'string' && viewportId.test(id) && !ids.has(id.toLowerCase()),
      'ID de viewport inválido ou duplicado',
    )
    ids.add(id.toLowerCase())
    const dimension = (value: unknown): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 4096
    check(
      dimension(width) && dimension(height) && width * height <= maxScreenshotPixels,
      'Viewport deve ter até 4096 pixels por eixo e 4.194.304 pixels de área',
    )
    return { id, width, height }
  })
}

/** Validates a bounded path to extract a value from a recorded observation. */
export function validatePath(path: unknown): asserts path is PropertyPath {
  check(
    Array.isArray(path) &&
      path.length <= 16 &&
      path.every(
        (key: unknown) =>
          (typeof key === 'string' && key.length > 0 && key.length <= 100) ||
          (typeof key === 'number' && Number.isSafeInteger(key) && key >= 0),
      ),
    'path deve conter até 16 chaves ou índices não negativos',
  )
}

/** Validates the endpoint and projection used to confirm version identity. */
export function validateVersionCheck(input: unknown, baseline: URL): VersionCheck | undefined {
  if (input === undefined) return undefined
  checkShape(input, ['url', 'path'], 'mission.comparison.versionCheck')
  check(
    typeof input.url === 'string' && /^\/(?!\/)/.test(input.url),
    'Use um caminho de versão relativo à origem',
  )
  allowedRoute(input.url, baseline)
  const path = input.path ?? []
  validatePath(path)
  return { url: input.url, path }
}

/** Builds one replay and records the positions of the original plan's steps. */
export function prepareSteps(
  plan: ComparisonStep[],
  baseline: URL,
  target: ComparisonTarget,
  viewport: ComparisonViewport,
  versionCheck: VersionCheck | undefined,
  preconditions: ComparisonPrecondition[],
) {
  const [first] = plan
  check(first, 'Informe de 1 a 100 passos declarativos')
  const firstIsPrimary = first.action === 'session' && first.name === 'primary'
  const openSessions = new Set<unknown>()
  const targetOrigin = new URL(target.url).origin
  function adapt(step: ComparisonStep): ComparisonStep {
    if (step.action === 'session' && !openSessions.has(step.name)) {
      openSessions.add(step.name)
      if (viewport.width !== undefined)
        return { ...step, width: viewport.width, height: viewport.height }
    }
    if (
      urlActions.has(step.action) &&
      typeof step.url === 'string' &&
      /^(?:[a-z][\w+.-]*:|\/\/)/i.test(step.url)
    ) {
      return { ...step, url: targetOrigin + route(allowedRoute(step.url, baseline)) }
    }
    return step
  }
  const steps = [adapt(firstIsPrimary ? first : { action: 'session', name: 'primary' })]
  const indexes = firstIsPrimary ? [1] : []
  let versionStep
  if (versionCheck) {
    versionStep = steps.push({ action: 'api', url: versionCheck.url, saveAs: 'qaCompareVersion' })
    steps.push({
      action: 'assert',
      actual: { ref: 'qaCompareVersion', path: ['status'] },
      operator: 'equals',
      expected: 200,
    })
    steps.push({
      action: 'assert',
      actual: { ref: 'qaCompareVersion', path: ['body', ...versionCheck.path] },
      operator: 'equals',
      expected: target.version,
    })
  }
  for (const [index, planned] of plan.entries()) {
    if (index === 0 && firstIsPrimary) continue
    const expected = preconditions.filter((item) => item.step === index + 1)
    const step = adapt(planned)
    if (!expected.length) {
      indexes.push(steps.push(step))
      continue
    }
    const name = step.saveAs ?? `qaCompareFixture${index + 1}`
    indexes.push(steps.push({ ...step, saveAs: name }))
    for (const item of expected)
      steps.push({
        action: 'assert',
        operator: 'equals',
        actual: { ref: name, path: item.path ?? [] },
        expected: item.equals,
      })
  }
  const layoutStep = steps.push({ action: 'geometry' })
  check(steps.length <= 100, 'O plano excede 100 ações depois da configuração da comparação')
  return { steps, indexes, layoutStep, versionStep }
}

/** Rejects existing comparison paths that are not local directories. */
export function localDirectory(path: string) {
  try {
    check(lstatSync(path).isDirectory(), 'Use um diretório de comparação dentro da missão')
  } catch (error) {
    if (!isRecord(error) || error.code !== 'ENOENT') throw error
  }
}

function seal(directory: string, relative: string, load = false) {
  check(
    safeRelative(relative) === relative && !isAbsolute(relative),
    'Caminho de evidência inválido',
  )
  const parts = relative.split('/')
  let path = directory
  for (const part of parts.slice(0, -1)) {
    path = join(path, part)
    check(lstatSync(path).isDirectory(), 'Diretório de evidência inválido')
  }
  const filename = parts.at(-1)
  check(filename, 'Caminho de evidência inválido')
  path = join(path, filename)
  const entry = lstatSync(path)
  const cap = (relative.endsWith('.zip') ? 128 : 32) * 1024 * 1024
  check(entry.isFile() && entry.size <= cap, 'Evidência inválida ou acima do limite de tamanho')
  const fd = openSync(path, 'r')
  const hash = createHash('sha256')
  try {
    const stat = fstatSync(fd)
    check(
      stat.dev === entry.dev && stat.ino === entry.ino && stat.isFile() && stat.size === entry.size,
      'A evidência mudou durante a abertura',
    )
    const bytes = Buffer.allocUnsafe(load ? stat.size : Math.min(65536, stat.size))
    let total = 0
    while (total < stat.size) {
      const offset = load ? total : 0
      const n = readSync(
        fd,
        bytes,
        offset,
        Math.min(bytes.length - offset, stat.size - total),
        null,
      )
      check(n, 'A evidência mudou durante a leitura')
      hash.update(bytes.subarray(offset, offset + n))
      total += n
    }
    const final = fstatSync(fd)
    check(
      final.size === stat.size && final.mtimeMs === stat.mtimeMs,
      'A evidência mudou durante a leitura',
    )
    return {
      path: relative,
      hash: hash.digest('hex'),
      bytes: stat.size,
      content: load ? bytes : undefined,
    }
  } finally {
    closeSync(fd)
  }
}

/** Seals evidence metadata without loading the file into memory. */
export function sealArtifact(directory: string, relative: string): ArtifactReceipt {
  const { path, hash, bytes } = seal(directory, relative)
  return { path, hash, bytes }
}

/** Verifies a sealed artifact and optionally returns its contents. */
export function readArtifact(directory: string, receipt: ArtifactReceipt, load?: true): Buffer
export function readArtifact(directory: string, receipt: ArtifactReceipt, load: false): undefined
export function readArtifact(
  directory: string,
  receipt: ArtifactReceipt,
  load = true,
): Buffer | undefined {
  const evidence = seal(directory, receipt.path, load)
  check(
    evidence.hash === receipt.hash && evidence.bytes === receipt.bytes,
    `Evidência alterada: ${receipt.path}`,
  )
  return evidence.content
}
