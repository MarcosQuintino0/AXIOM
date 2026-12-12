import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { safeRelative, scopedPath } from '../context/safety.mjs'
import { requireThat as check } from '../core/store.mjs'
import { loopbackUrl, validateFixture } from './lifecycle-regression.mjs'
import { maxScreenshotPixels } from '../tools/visual-diff.mjs'

export function checkShape(value, fields, label) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key)), `Campos inválidos em ${label}`)
}

export function checkText(value, label, max = 4000) {
  check(typeof value === 'string' && value.trim() && value.length <= max, `Preencha ${label} (até ${max} caracteres)`)
  validateFixture(value)
  return value.trim()
}

const route = url => url.pathname + url.search + url.hash
const viewportId = /^[a-z0-9][a-z0-9-]{0,31}$/i
const knownActions = new Set(['inspect','session', 'clock', 'viewport', 'geometry', 'offline', 'network', 'networkWait', 'networkRelease',
  'navigate', 'reload', 'click', 'fill', 'select', 'check', 'press', 'wait', 'text', 'snapshot', 'controls', 'cells',
  'assert', 'api', 'database', 'download'])
const urlActions = new Set(['navigate', 'api', 'network'])

function allowedRoute(value, baseline) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\\\s]/.test(value), 'Use uma rota local válida')
  const url = loopbackUrl(new URL(value, baseline).href)
  check(url.origin === baseline.origin, 'Rota fora da origem de referência registrada')
  return url
}

export function validateCompareSteps(steps, baseline) {
  check(Array.isArray(steps) && steps.length > 0 && steps.length <= 100, 'Informe de 1 a 100 passos declarativos')
  validateFixture(steps)
  for (const step of steps) {
    check(knownActions.has(step?.action), 'Ação de comparação inexistente')
    check(!Object.hasOwn(step, 'saveAs') || (typeof step.saveAs === 'string' && step.saveAs.length <= 100 &&
      !step.saveAs.startsWith('qaCompare')), 'Nome de observação inválido ou reservado')
    if (urlActions.has(step.action)) allowedRoute(step.url, baseline)
    if (step.action === 'fill') {
      check(!/password|passwd|secret|token|credential|authorization/i.test(JSON.stringify(step.target ?? '')),
        'Use somente campos de uma massa sintética')
    }
  }
}

export function comparisonTargets(mission, candidate) {
  checkShape(candidate, ['version', 'url'], 'candidate')
  const originalVersion = checkText(mission.version, 'mission.version', 180)
  const candidateVersion = checkText(candidate.version, 'candidate.version', 180)
  check(originalVersion !== candidateVersion && originalVersion !== 'não verificada' && candidateVersion !== 'não verificada',
    'Use versões registradas e distintas')
  const baselineUrl = loopbackUrl(mission.url)
  const candidateUrl = loopbackUrl(candidate.url)
  check(baselineUrl.origin !== candidateUrl.origin && route(baselineUrl) === route(candidateUrl),
    'Use origens locais distintas com a mesma rota, parâmetros e fragmento')
  const targets = mission.comparison?.targets
  check(Array.isArray(targets) && targets.length > 0 && targets.length <= 20, 'Registre os alvos autorizados em mission.comparison.targets')
  const matching = targets.filter(item => item?.version === candidateVersion && typeof item.url === 'string' &&
    loopbackUrl(item.url).href === candidateUrl.href)
  check(matching.length === 1, 'A candidata exige uma autorização única de versão e URL na missão')
  checkShape(matching[0], ['version', 'url', 'databasePath'], 'mission.comparison.targets')
  return {
    baseline: { version: originalVersion, url: baselineUrl.href, databasePath: mission.database?.path },
    candidate: { version: candidateVersion, url: candidateUrl.href, databasePath: matching[0].databasePath },
  }
}

export async function comparisonDatabases(ctx, targets, usesDatabase) {
  if (!usesDatabase) return {}
  check(ctx.mission.database?.tables, 'Leitura de banco não autorizada na missão')
  async function inspect({ databasePath }) {
    const relative = safeRelative(databasePath)
    check(relative && !relative.toLowerCase().startsWith('.qa/'), 'Informe um SQLite autorizado dentro da missão para cada versão')
    const file = await scopedPath(ctx.root, relative)
    const stat = await lstat(file, { bigint: true })
    check(stat.isFile() && stat.size <= 128n * 1024n * 1024n, 'Use um arquivo SQLite existente de até 128 MiB')
    return { relative, stat }
  }
  const [base, candidate] = await Promise.all([inspect(targets.baseline), inspect(targets.candidate)])
  check(base.relative.toLowerCase() !== candidate.relative.toLowerCase() &&
    (base.stat.dev !== candidate.stat.dev || base.stat.ino !== candidate.stat.ino),
    'Cada versão exige seu próprio arquivo SQLite sintético')
  return { baseline: base.relative, candidate: candidate.relative }
}

export function comparisonViewports(input, steps) {
  if (input === undefined) return [{ id: 'default' }]
  check(Array.isArray(input) && input.length >= 1 && input.length <= 4, 'Use de 1 a 4 viewports')
  check(!steps.some(s => s.action === 'viewport' || (s.action === 'session' && (s.width !== undefined || s.height !== undefined))),
    'Escolha as dimensões nos viewports ou nos passos do plano')
  const ids = new Set()
  return input.map(view => {
    checkShape(view, ['id', 'width', 'height'], 'viewport')
    const { id, width, height } = view
    check(typeof id === 'string' && viewportId.test(id) && !ids.has(id.toLowerCase()), 'ID de viewport inválido ou duplicado')
    ids.add(id.toLowerCase())
    check([width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096) && width * height <= maxScreenshotPixels,
      'Viewport deve ter até 4096 pixels por eixo e 4.194.304 pixels de área')
    return { id, width, height }
  })
}

export function validateVersionCheck(input, baseline) {
  if (input === undefined) return undefined
  checkShape(input, ['url', 'path'], 'mission.comparison.versionCheck')
  check(typeof input.url === 'string' && /^\/(?!\/)/.test(input.url), 'Use um caminho de versão relativo à origem')
  allowedRoute(input.url, baseline)
  return { url: input.url, path: input.path ?? [] }
}

export function prepareSteps(plan, baseline, target, viewport, versionCheck, preconditions) {
  const firstIsPrimary = plan[0].action === 'session' && plan[0].name === 'primary'
  const openSessions = new Set()
  const targetOrigin = new URL(target.url).origin
  function adapt(step) {
    if (step.action === 'session' && !openSessions.has(step.name)) {
      openSessions.add(step.name)
      if (viewport.width !== undefined) return { ...step, width: viewport.width, height: viewport.height }
    }
    if (urlActions.has(step.action) && /^(?:[a-z][\w+.-]*:|\/\/)/i.test(step.url)) {
      return { ...step, url: targetOrigin + route(allowedRoute(step.url, baseline)) }
    }
    return step
  }
  const steps = [adapt(firstIsPrimary ? plan[0] : { action: 'session', name: 'primary' })]
  const indexes = firstIsPrimary ? [1] : []
  let versionStep
  if (versionCheck) {
    versionStep = steps.push({ action: 'api', url: versionCheck.url, saveAs: 'qaCompareVersion' })
    steps.push({ action: 'assert', actual: { ref: 'qaCompareVersion', path: ['status'] }, operator: 'equals', expected: 200 })
    steps.push({ action: 'assert', actual: { ref: 'qaCompareVersion', path: ['body', ...versionCheck.path] }, operator: 'equals', expected: target.version })
  }
  for (let i = firstIsPrimary ? 1 : 0; i < plan.length; i++) {
    const expected = preconditions.filter(item => item.step === i + 1)
    const step = adapt(plan[i])
    if (!expected.length) {
      indexes.push(steps.push(step))
      continue
    }
    const name = step.saveAs ?? `qaCompareFixture${i + 1}`
    indexes.push(steps.push({ ...step, saveAs: name }))
    for (const item of expected) steps.push({
      action: 'assert', operator: 'equals', actual: { ref: name, path: item.path ?? [] }, expected: item.equals,
    })
  }
  const layoutStep = steps.push({ action: 'geometry' })
  check(steps.length <= 100, 'O plano excede 100 ações depois da configuração da comparação')
  return { steps, indexes, layoutStep, versionStep }
}

export function localDirectory(path) {
  try {
    check(lstatSync(path).isDirectory(), 'Use um diretório de comparação dentro da missão')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function seal(directory, relative, load = false) {
  check(safeRelative(relative) === relative && !isAbsolute(relative), 'Caminho de evidência inválido')
  const parts = relative.split('/')
  let path = directory
  for (const part of parts.slice(0, -1)) {
    path = join(path, part)
    check(lstatSync(path).isDirectory(), 'Diretório de evidência inválido')
  }
  path = join(path, parts.at(-1))
  const entry = lstatSync(path)
  const cap = (relative.endsWith('.zip') ? 128 : 32) * 1024 * 1024
  check(entry.isFile() && entry.size <= cap, 'Evidência inválida ou acima do limite de tamanho')
  const fd = openSync(path, 'r')
  const hash = createHash('sha256')
  try {
    const stat = fstatSync(fd)
    check(stat.dev === entry.dev && stat.ino === entry.ino && stat.isFile() && stat.size === entry.size,
      'A evidência mudou durante a abertura')
    const bytes = Buffer.allocUnsafe(load ? stat.size : Math.min(65536, stat.size))
    let total = 0
    while (total < stat.size) {
      const offset = load ? total : 0
      const n = readSync(fd, bytes, offset, Math.min(bytes.length - offset, stat.size - total), null)
      check(n, 'A evidência mudou durante a leitura')
      hash.update(bytes.subarray(offset, offset + n))
      total += n
    }
    const final = fstatSync(fd)
    check(final.size === stat.size && final.mtimeMs === stat.mtimeMs, 'A evidência mudou durante a leitura')
    return { path: relative, hash: hash.digest('hex'), bytes: stat.size, content: load ? bytes : undefined }
  } finally {
    closeSync(fd)
  }
}

export function sealArtifact(directory, relative) {
  const { content, ...receipt } = seal(directory, relative)
  return receipt
}

export function readArtifact(directory, receipt, load = true) {
  const evidence = seal(directory, receipt.path, load)
  check(evidence.hash === receipt.hash && evidence.bytes === receipt.bytes, `Evidência alterada: ${receipt.path}`)
  return evidence.content
}
