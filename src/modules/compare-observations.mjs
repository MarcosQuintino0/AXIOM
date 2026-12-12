import { isDeepStrictEqual as equal } from 'node:util'
import { checkText, checkShape, readArtifact } from './compare-scope.mjs'
import { requireThat as check } from '../core/store.mjs'
import { decodeScreenshot, pixelDiff } from '../tools/visual-diff.mjs'

const layers = new Map([
  ['text', 'ui'], ['select', 'ui'], ['cells', 'ui'], ['controls', 'ui'], ['geometry', 'responsiveness'],
  ['assert', 'assertion'], ['api', 'api'], ['download', 'download'], ['database', 'database'],
  ['networkWait', 'network'], ['snapshot', 'accessibility'], ['inspect','accessibility'],
])
const finalLayers = { screenshot: 'visual', accessibility: 'accessibility', layout: 'responsiveness', duration: 'timing' }
const idPattern = /^[a-z0-9][a-z0-9-]{0,39}$/i
const has = (obj, name) => Object.hasOwn(obj, name)
const missing = Symbol('missing')

function sameRoute(value, origin) {
  const url = new URL(value)
  if (url.origin !== origin) return value
  return url.pathname + url.search + url.hash
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  }
  return value
}

function unordered(list) {
  check(Array.isArray(list), 'A comparação sem ordem exige listas')
  return list.map(canonical).sort((a, b) => {
    const first = JSON.stringify(a), second = JSON.stringify(b)
    return first < second ? -1 : first > second ? 1 : 0
  })
}

export function project(value, path = []) {
  for (const key of path) {
    if (!value || typeof value !== 'object' || !has(value, key)) return missing
    value = value[key]
  }
  return value
}

export function validatePath(path) {
  check(Array.isArray(path) && path.length <= 16 && path.every(k =>
    (typeof k === 'string' && k.length > 0 && k.length <= 100) || (Number.isSafeInteger(k) && k >= 0)),
  'path deve conter até 16 chaves ou índices não negativos')
}

function defaults(steps) {
  return [
    ...steps.flatMap(({ action, format }, i) => layers.has(action) ? [{ id: `${action}-${i + 1}`, at: i + 1,
      layer: (action === 'download' && format !== 'text') || (action === 'api' && format === 'csv') ? 'csv' : layers.get(action) }] : []),
    { id: 'accessibility', at: 'accessibility', layer: 'accessibility' },
    { id: 'horizontal-overflow', at: 'layout', layer: 'responsiveness', path: ['overflow', 'x'] },
    { id: 'screenshot', at: 'screenshot', layer: 'visual', visual: visualOptions() },
  ]
}

function visualOptions(input = {}) {
  checkShape(input, ['channelTolerance', 'maxChangedRatio', 'maxNoiseRatio', 'region'], 'visual')
  const { channelTolerance = 12, maxChangedRatio = 0, maxNoiseRatio = 0, region } = input
  check(Number.isInteger(channelTolerance) && channelTolerance >= 0 && channelTolerance < 255 &&
    [maxChangedRatio, maxNoiseRatio].every(n => Number.isFinite(n) && n >= 0 && n < 1) &&
    maxNoiseRatio <= maxChangedRatio, 'Tolerâncias visuais inválidas')
  if (region !== undefined) {
    checkShape(region, ['x', 'y', 'width', 'height'], 'visual.region')
    check([region.x, region.y, region.width, region.height].every(n => Number.isInteger(n) && n >= 0 && n <= 4096) &&
      region.width > 0 && region.height > 0, 'Região visual inválida')
  }
  return { channelTolerance, maxChangedRatio, maxNoiseRatio, region }
}

function timingOptions(input) {
  checkShape(input, ['maxIncreaseMs', 'maxIncreaseRatio'], 'timing')
  const { maxIncreaseMs, maxIncreaseRatio } = input
  check(Number.isFinite(maxIncreaseMs) && maxIncreaseMs >= 0 && maxIncreaseMs <= 45000 &&
    Number.isFinite(maxIncreaseRatio) && maxIncreaseRatio >= 0 && maxIncreaseRatio <= 10,
  'Informe limites válidos de aumento em ms e fração para timing')
  return { maxIncreaseMs, maxIncreaseRatio }
}

function normalizedRule(input, mode) {
  checkShape(input, ['source', 'expectation', 'baseline', 'candidate'], 'rule')
  const source = checkText(input.source, 'rule.source')
  check(['preserve', 'change'].includes(input.expectation), 'rule.expectation deve ser preserve ou change')
  if (input.expectation === 'preserve') check(!has(input, 'candidate'), 'Uma regra de preservação usa o valor de referência')
  const rule = { ...input, source }
  if (mode === 'unordered') {
    for (const side of ['baseline', 'candidate']) if (has(rule, side)) rule[side] = unordered(rule[side])
  }
  if (input.expectation === 'change') {
    check(has(rule, 'baseline') && has(rule, 'candidate') && !equal(rule.baseline, rule.candidate),
      'Informe valores de referência e candidata distintos para uma mudança prevista')
  }
  return rule
}

export function validateChecks(input, steps, repeats) {
  if (input === undefined) return defaults(steps)
  check(Array.isArray(input) && input.length >= 1 && input.length <= 100, 'Informe de 1 a 100 verificações')
  const ids = new Set()
  return input.map(item => {
    checkShape(item, ['id', 'at', 'path', 'mode', 'rule', 'visual', 'timing'], 'check')
    const { id, at, path, mode = 'exact' } = item
    check(typeof id === 'string' && idPattern.test(id) && !ids.has(id), 'ID de verificação inválido ou duplicado')
    ids.add(id)
    const step = Number.isSafeInteger(at) ? steps[at - 1] : undefined
    const timing = item.timing !== undefined ? timingOptions(item.timing) : undefined
    const layer = timing || at === 'duration' ? 'timing' : step?.action === 'download' && step.format !== 'text' ? 'csv' :
      step?.action === 'api' && step.format === 'csv' ? 'csv' : layers.get(step?.action) ?? finalLayers[at]
    check((Number.isSafeInteger(at) && !!step && (timing || layers.has(step.action))) ||
      (typeof at === 'string' && Object.hasOwn(finalLayers, at)), 'Verificação aponta para um passo ou observação inexistente')
    check(['exact', 'unordered'].includes(mode), 'Modo de comparação inválido')
    if (path !== undefined) validatePath(path)
    const rule = item.rule === undefined ? undefined : normalizedRule(item.rule, mode)
    if (at === 'screenshot') {
      check(!path && mode === 'exact' && !timing, 'Use visual para delimitar uma captura')
      if (rule?.expectation === 'change') check([rule.baseline, rule.candidate].every(v =>
        typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)), 'Mudança visual prevista exige SHA-256 das duas capturas aprovadas')
      else check(!rule || !has(rule, 'baseline'), 'A regra visual de preservação usa as tolerâncias em visual')
    } else check(item.visual === undefined, 'visual exige at=screenshot')
    if (timing || at === 'duration') {
      check(!path && mode === 'exact' && (!timing || (repeats >= 3 && rule?.expectation === 'preserve' && !has(rule, 'baseline') &&
        (at === 'duration' || Number.isInteger(at)))), 'Um limite de tempo exige três amostras e uma regra de preservação')
      check(timing || !rule, 'Use timing para declarar um limite de tempo')
    }
    return { ...item, layer, rule, timing, visual: at === 'screenshot' ? visualOptions(item.visual) : undefined }
  })
}

function observed(execution, at) {
  const { result, indexes, origin, layoutStep } = execution
  if (!result || !['passed', 'failed'].includes(result.status)) return missing
  if (at === 'accessibility') {
    if (result.status !== 'passed') return missing
    at = 'final-snapshot'
  }
  if (at === 'duration') return result.status === 'passed' ? result.durationMs : missing
  const seen = at === 'final-snapshot' ? { action: 'snapshot', value: result.finalSnapshot } :
    result.observations?.find(row => row.step === (at === 'layout' ? layoutStep : indexes[at - 1]))
  const error = result.error
  if (!seen && Number.isInteger(at) && result.status === 'failed' && error?.step === indexes[at - 1] && error.action === 'assert' &&
    ['actual', 'expected', 'operator'].every(key => has(error, key))) {
    const { actual, expected, operator } = error
    return { actual, expected, operator, passed: false }
  }
  if (!seen || !has(seen, 'value')) return missing
  const { action, value } = seen
  if (action === 'assert') return { ...value, passed: true }
  if (action === 'snapshot') return !value || value.truncated ? missing : { ...value, url: sameRoute(value.url, origin) }
  if (action === 'networkWait') return { ...value, url: sameRoute(value.url, origin) }
  if (action === 'database') return value.hasMore ? missing : { ...value, rows: unordered(value.rows) }
  if (action === 'controls' && value.count > value.controls.length) return missing
  if (action === 'download') {
    const { artifact, ...content } = value
    return content
  }
  return value
}

export function validatePreconditions(items, steps) {
  check(Array.isArray(items) && items.length <= 12, 'Use até 12 precondições da massa')
  for (const item of items) {
    checkShape(item, ['step', 'path', 'equals'], 'fixture.preconditions')
    check(Number.isSafeInteger(item.step) && layers.has(steps[item.step - 1]?.action) && has(item, 'equals'),
      'A precondição deve indicar um passo observável e seu valor')
    if (item.path !== undefined) validatePath(item.path)
  }
  return items
}

export function fixtureProblems(execution, fixture, versionCheck) {
  const errors = []
  if (versionCheck) {
    const version = execution.result?.observations?.find(row => row.step === execution.versionStep && row.action === 'api')?.value
    if (version?.status !== 200 || project(version.body, versionCheck.path) !== execution.version) {
      errors.push('A versão servida não corresponde à versão registrada')
    }
  }
  for (const item of fixture.preconditions) {
    const value = execution.result?.observations?.find(row => row.step === execution.indexes[item.step - 1])?.value
    if (value === undefined || !equal(project(value, item.path), item.equals)) {
      errors.push(`O passo ${item.step} não comprovou a precondição da massa`)
    }
  }
  return errors
}

function example(value) {
  const result = JSON.stringify(value)
  return result.length <= 240 ? value : { preview: result.slice(0, 240), truncated: true }
}

function changedPaths(base, candidate) {
  const changes = []
  function visit(a, b, path) {
    if (changes.length === 12 || equal(a, b)) return
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && path.length < 12) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        visit(has(a, key) ? a[key] : missing, has(b, key) ? b[key] : missing, [...path, key])
        if (changes.length === 12) break
      }
    } else changes.push(path)
  }
  visit(base, candidate, [])
  return changes
}

function ariaDelta(base, candidate) {
  if (typeof base?.aria !== 'string' || typeof candidate?.aria !== 'string') return undefined
  const left = base.aria.split('\n').map(line => line.trim()).filter(Boolean)
  const right = candidate.aria.split('\n').map(line => line.trim()).filter(Boolean)
  function removed(a, b) {
    const counts = new Map()
    for (const line of b) counts.set(line, (counts.get(line) ?? 0) + 1)
    return a.filter(line => {
      const count = counts.get(line) ?? 0
      if (count) counts.set(line, count - 1)
      return count === 0
    }).slice(0, 12)
  }
  return { removed: removed(left, right), added: removed(right, left) }
}

const stable = samples => samples.every(row => equal(row, samples[0]))
const verdict = (status, reason) => ({ status, reason })

function valueVerdict(base, candidate, rule, step, assertionSource) {
  if (rule) {
    if (has(rule, 'baseline') && !equal(base, rule.baseline)) return verdict('inconclusive', 'A referência não corresponde ao oráculo')
    if (rule.expectation === 'change') return equal(candidate, rule.candidate)
      ? verdict('expected-change', 'As duas versões correspondem aos valores previstos')
      : verdict('inconclusive', 'A candidata não corresponde à mudança prevista')
    return equal(base, candidate) ? verdict('unchanged', 'A observação preservou o valor de referência') :
      verdict('regression', 'A candidata violou a regra de preservação registrada')
  }
  if (assertionSource && step?.action === 'assert' && base?.passed === true && candidate?.passed === false &&
    base.operator === candidate.operator && equal(base.expected, candidate.expected)) {
    return verdict('regression', 'A mesma asserção passou na referência e falhou na candidata')
  }
  if (step?.action === 'assert' && base?.passed === false) return verdict('inconclusive', 'A asserção já falhava na referência')
  return equal(base, candidate) ? verdict('unchanged', 'A observação se repetiu nas duas versões') :
    verdict('inconclusive', 'Diferença reproduzida sem oráculo para classificá-la')
}

function valueReport(groups, item, { step, assertionSource }) {
  const sample = execution => {
    const value = project(observed(execution, item.at), item.path)
    return value !== missing && item.mode === 'unordered' ? unordered(value) : value
  }
  const [baseline, candidate] = groups.map(group => group.map(sample))
  if ([...baseline, ...candidate].includes(missing)) return verdict('inconclusive', 'Observação ausente, incompleta ou truncada')
  if (!stable(baseline) || !stable(candidate)) return verdict('inconclusive', 'A observação variou entre repetições da mesma versão')
  const [base, next] = [baseline[0], candidate[0]]
  const source = item.rule?.source ?? assertionSource
  return {
    ...valueVerdict(base, next, item.rule, step, assertionSource), source,
    baseline: example(base), candidate: example(next), changedPaths: changedPaths(base, next),
    aria: item.layer === 'accessibility' ? ariaDelta(base, next) : undefined,
  }
}

function timeReport(groups, item) {
  const values = execution => {
    if (item.at === 'duration') return observed(execution, 'duration')
    if (execution.result?.status !== 'passed') return missing
    return execution.result.observations?.find(o => o.step === execution.indexes[item.at - 1])?.durationMs
  }
  const [baseline, candidate] = groups.map(group => group.map(values))
  if (![...baseline, ...candidate].every(v => Number.isFinite(v) && v >= 0)) return verdict('inconclusive', 'Amostra de tempo incompleta')
  function summarize(all) {
    const samples = [...all].sort((a, b) => a - b)
    const left = samples[Math.floor((samples.length - 1) / 2)]
    const right = samples[Math.floor(samples.length / 2)]
    return { samples: all, min: samples[0], median: (left + right) / 2, max: samples.at(-1) }
  }
  const [base, next] = [summarize(baseline), summarize(candidate)]
  const deltaMs = next.median - base.median
  const metrics = { baseline: base, candidate: next, medianDeltaMs: deltaMs,
    medianDeltaRatio: base.median ? deltaMs / base.median : null }
  if (!item.timing) return { ...verdict('inconclusive', 'Tempos medidos sem limite de desempenho declarado'), ...metrics }
  const { maxIncreaseMs, maxIncreaseRatio } = item.timing
  const threshold = value => Math.max(maxIncreaseMs, maxIncreaseRatio * value)
  const assessment = next.min - base.max > threshold(base.max) ? verdict('regression', 'Todas as amostras excederam os dois limites') :
    next.max - base.min <= threshold(base.min) ? verdict('unchanged', 'As amostras ficaram dentro dos limites') :
      verdict('inconclusive', 'A dispersão das amostras atravessou os limites')
  return { ...assessment, ...metrics, source: item.rule.source }
}

function visualReport(groups, item, { directory, screenshotCache, saveDiff }) {
  const { channelTolerance, maxChangedRatio, maxNoiseRatio, region } = item.visual
  const imageFor = execution => {
    check(execution.result?.status === 'passed', 'Uma das capturas pertence a uma execução incompleta')
    const receipt = execution.artifacts?.screenshot
    check(receipt, 'Captura ausente em uma das repetições')
    if (!screenshotCache.has(receipt.hash)) screenshotCache.set(receipt.hash, decodeScreenshot(readArtifact(directory, receipt)))
    return { image: screenshotCache.get(receipt.hash), hash: receipt.hash }
  }
  const [baseline, candidate] = groups.map(group => group.map(imageFor))
  const measure = (a, b, options = {}) => pixelDiff(a.image, b.image, { channelTolerance, region, ...options })
  const noise = group => Math.max(0, ...group.flatMap((a, i) => group.slice(i + 1).map(b => measure(a, b).metrics.pixelRatio)))
  const baselineNoise = noise(baseline), candidateNoise = noise(candidate)
  const { metrics, png } = measure(baseline[0], candidate[0], { details: true, image: true })
  const cross = baseline.flatMap((a, i) => candidate.map((b, j) => i || j ? measure(a, b).metrics.pixelRatio : metrics.pixelRatio))
  const lowest = Math.min(...cross), highest = Math.max(...cross)
  const evidence = { ...metrics, baselineNoise, candidateNoise, crossPixelRatio: { min: lowest, max: highest },
    baselineHash: baseline[0].hash, candidateHash: candidate[0].hash, difference: png ? saveDiff(item.id, png) : undefined }
  let assessment
  if (baselineNoise > maxNoiseRatio || candidateNoise > maxNoiseRatio || (lowest <= maxChangedRatio && highest > maxChangedRatio)) {
    assessment = verdict('inconclusive', 'A variação entre capturas impede uma conclusão visual')
  } else if (item.rule?.expectation === 'change') {
    const [baseApproved, nextApproved] = [[baseline, item.rule.baseline], [candidate, item.rule.candidate]]
      .map(([group, sha]) => group.every(s => s.hash === sha))
    assessment = baseApproved && nextApproved && lowest > maxChangedRatio
      ? verdict('expected-change', 'As capturas reproduziram a mudança visual aprovada')
      : verdict('inconclusive', 'As capturas não correspondem à mudança visual aprovada')
  } else if (highest <= maxChangedRatio) assessment = verdict('unchanged', 'Capturas dentro da tolerância')
  else assessment = item.rule?.expectation === 'preserve' ? verdict('regression', 'Diferença visual reproduzida acima da tolerância') :
    verdict('inconclusive', 'Diferença visual reproduzida sem regra de preservação')
  return { ...assessment, source: item.rule?.source, visual: evidence }
}

export function compareObservations({ checks, steps, assertionSource, fixture, versionCheck, groups, directory, saveDiff }) {
  const missingRun = groups.some(group => group.some(run => !run.result || !run.artifactsVerified))
  const problems = missingRun ? ['Uma repetição ou sua evidência está incompleta'] :
    [...new Set(groups.flatMap(group => group.flatMap(run => [
      ...fixtureProblems(run, fixture, versionCheck),
      ...(run.result.unsettledNetwork?.length ? ['Uma repetição terminou com intervenção de rede pendente'] : []),
    ])))].sort()
  const screenshotCache = new Map()
  const observations = checks.map(item => {
    let comparison
    if (problems.length) comparison = verdict('inconclusive', problems.join('. '))
    else {
      try {
        if (item.at === 'screenshot') comparison = visualReport(groups, item, { directory, screenshotCache, saveDiff })
        else if (item.layer === 'timing') comparison = timeReport(groups, item)
        else {
          const step = steps[item.at - 1]
          const productRef = operand => typeof operand?.ref === 'string' &&
            steps.slice(0, item.at - 1).some(s => s.saveAs === operand.ref && s.action !== 'assert' && layers.has(s.action))
          const target = step?.actual?.target && Object.keys(step.actual).every(k => ['target', 'property'].includes(k))
          const source = !item.path && (target || productRef(step?.actual) || productRef(step?.expected)) ? assertionSource : undefined
          comparison = valueReport(groups, item, { step, assertionSource: source })
        }
      } catch (cause) {
        comparison = verdict('inconclusive', `Evidência indisponível. ${cause.message}`)
      }
    }
    return { id: item.id, at: item.at, layer: item.layer, ...comparison }
  })
  let duration
  if (!missingRun) duration = timeReport(groups, { at: 'duration' })
  const runProblems = groups.flatMap(group => group.filter(run => run.result?.status === 'error' || !run.result)
    .map(run => ({ side: run.side, attempt: run.attempt, error: run.result?.error?.action ?? run.status })))
  return { observations, duration, problems, runProblems }
}
