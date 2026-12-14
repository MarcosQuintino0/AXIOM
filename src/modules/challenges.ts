import { requireThat as check } from '../core/shared/assertions.js'
import { canonicalDigest } from './scenario.js'

interface Example {
  run: string
  step: number
}
interface Model {
  examples: Example[]
  constant: boolean
  skip?: boolean
  first?: unknown
  token?: string
  fields?: Set<string>
}
interface Request {
  url?: unknown
  method?: unknown
  format?: unknown
  pathSegments?: unknown
  body?: unknown
}

/** In-memory models for comparisons of the same request and observation. */
export type ComparisonModels = Map<string, Model>

// Look for a simpler explanation that still fits the *observed* comparisons.
// Never return field names or data. A compatible model is only a question.
function copies(
  value: unknown,
  expected: unknown,
  path: string[] = [],
  matches = new Set<string>(),
): Set<string> {
  if (value === expected) matches.add(JSON.stringify(path))
  if (value && typeof value === 'object' && path.length < 8)
    for (const [k, v] of Object.entries(value)) copies(v, expected, [...path, k], matches)
  return matches
}

function eligibleComparison(request: Request, value: unknown, passed: boolean) {
  return (
    passed &&
    ['number', 'boolean', 'string'].includes(typeof value) &&
    (JSON.stringify(request.body)?.length ?? 0) <= 4096 &&
    String(value).length <= 256
  )
}

interface Comparison {
  context: string
  request: Request
  path: readonly (string | number)[]
  ref: Example
  value: unknown
  passed: boolean
}

function refineModel(model: Model, fields: Set<string>, token: string, { value, ref }: Comparison) {
  if (value !== model.first) model.constant = false
  check(model.fields, 'Modelo de comparação sem campos')
  for (const field of model.fields) if (!fields.has(field)) model.fields.delete(field)
  if (token !== model.token && (model.examples.length === 1 || value !== model.first))
    model.examples[1] = ref
}

/** Update the possible explanations for a reached assertion. */
export function recordComparison(models: ComparisonModels, comparison: Comparison) {
  const { context, request, path, ref, value, passed } = comparison
  const key = JSON.stringify([
    context,
    request.url,
    request.method ?? 'GET',
    request.format ?? 'json',
    request.pathSegments,
    path,
  ])
  const model: Model = models.get(key) ?? { examples: [], constant: true }
  models.set(key, model)
  if (model.skip) return
  if (!eligibleComparison(request, value, passed)) {
    model.skip = true
    return
  }
  const token = canonicalDigest(request.body)
  const fields = copies(request.body, value)
  if (!model.examples.length) {
    model.first = value
    model.token = token
    model.fields = fields
    model.examples.push(ref)
    return
  }
  refineModel(model, fields, token, comparison)
}

/** Suggest a distinguishing observation for a compatible explanation. */
export function challenge(models: ComparisonModels) {
  for (const { skip, examples, constant, fields } of models.values()) {
    if (skip || examples.length < 2 || (!constant && !fields?.size)) continue
    const kind = constant ? 'constant' : 'copy'
    return {
      examples,
      kind,
      action: constant
        ? 'Estas entradas distintas admitiriam uma resposta fixa. Qual alteração válida obriga a regra a produzir outro resultado?'
        : 'Nestas leituras bastaria devolver um campo da entrada. Se houver transformação, escolha dados que obriguem o resultado a diferir de todos os operandos.',
    }
  }
  return undefined
}
