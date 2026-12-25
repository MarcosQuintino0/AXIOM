import { isRecord } from '../../../contracts/record.js'
import { type Collected, succeeded } from './equivalence.js'
import { isRead, matchesApi, type ProbeFile } from './requests.js'
import { callsLiteralRead, checkRequiredFields } from './required-field.js'

/** Fixed text: it never repeats fields, paths, requests or answers. */
const INCONCLUSIVE =
  'Cobertura inconclusiva: as respostas iguais não demonstram todos os campos exigidos nas duas versões. Isso não indica defeito. Confira as requisições e a massa de dados.'

interface Binding {
  api: string
  fields: readonly string[]
}

/** Kept apart from the file, so that no report, digest or copy of it carries the fields. */
const bindings = new WeakMap<ProbeFile, Binding>()

function ensure(condition: boolean): asserts condition {
  if (!condition) throw new Error(INCONCLUSIVE)
}

/** The operation is literal, every path can be checked and no exclusion hides any of them. */
function isVerifiable(file: ProbeFile, { api, fields }: Binding): boolean {
  const paths = checkRequiredFields(file, fields)
  return callsLiteralRead(file, api) && paths.status === 'checked' && !paths.hiding.length
}

/**
 * Require that equal answers of `api` also show these fields, such as "items[].amount". It holds
 * for this very instance of the file, in memory only, and a new call replaces the previous one.
 * Throws when the binding cannot be verified. The file stays bound, so it cannot pass later as a
 * file without requirements.
 */
export function bindObservedFields(file: ProbeFile, api: string, fields: readonly string[]): void {
  const binding = { api, fields: [...new Set(fields)] }
  bindings.set(file, binding)
  ensure(isVerifiable(file, binding))
}

/** True for this very instance once it was bound, even when the binding was refused. */
export const hasObservedFields = (file: ProbeFile | undefined): boolean =>
  file !== undefined && bindings.has(file)

const LIST = '[]'

interface OpenList {
  list: readonly unknown[]
  next: number
  /** Position in the path of what comes after the list. */
  after: number
}

/** Follow own properties until the next list of the path or its end. */
function descend(
  start: unknown,
  path: readonly string[],
  from: number,
): OpenList | 'missing' | 'present' {
  let value = start
  for (let at = from; at < path.length; at++) {
    const step = path[at]!
    if (step === LIST)
      return Array.isArray(value) ? { list: value, next: 0, after: at + 1 } : 'missing'
    if (!isRecord(value) || !Object.hasOwn(value, step)) return 'missing'
    value = value[step]
  }
  return 'present'
}

/**
 * True when the path ends in at least one value, null included, and no list position lacks it. An
 * empty list gives no example, but does not undo the examples of its siblings. The open lists are
 * kept in an explicit stack, never deeper than the path.
 */
function appears(body: unknown, path: readonly string[]): boolean {
  const open: OpenList[] = []
  let seen = false
  let found = descend(body, path, 0)
  for (;;) {
    if (found === 'missing') return false
    if (found === 'present') seen = true
    else open.push(found)
    let top = open.at(-1)
    while (top && top.next >= top.list.length) {
      open.pop()
      top = open.at(-1)
    }
    if (!top) return seen
    found = descend(top.list[top.next++], path, top.after)
  }
}

/** Invalid JSON becomes `undefined`, which has no field. */
function parsedBody(body: string): unknown {
  try {
    const value: unknown = JSON.parse(body)
    return value
  } catch {
    return undefined
  }
}

function showsAll(body: string, paths: readonly (readonly string[])[]): boolean {
  const value = parsedBody(body)
  return paths.every((path) => appears(value, path))
}

/** Both lists hold every read of the file, in order: a lost answer cannot go unnoticed. */
function isComplete(file: ProbeFile, collected: readonly Collected[]): boolean {
  const reads = file.requisicoes.filter(isRead)
  return (
    collected.length === reads.length && collected.every(({ item }, index) => item === reads[index])
  )
}

/**
 * Refuse equal answers that do not show the bound fields. Each successful pair of the operation
 * has to be 200 in both versions and show every field in both bodies, and at least one such pair
 * has to exist. Calls refused alike by both versions do not count. Without a binding it does
 * nothing. Call it only after the comparison found no difference: a failure here means lack of
 * evidence, not a defect.
 */
export function assertObservedFields(
  file: ProbeFile,
  api: string,
  original: readonly Collected[],
  changed: readonly Collected[],
): void {
  const binding = bindings.get(file)
  if (!binding) return
  ensure(binding.api === api && isVerifiable(file, binding))
  ensure(isComplete(file, original) && isComplete(file, changed))
  const paths = binding.fields.map((field) => field.match(/\[\]|[^.[\]]+/g) ?? [])
  let observed = 0
  for (const [index, { item, resposta: before }] of original.entries()) {
    if (!matchesApi(item, api)) continue
    const after = changed[index]?.resposta
    ensure(after?.status === before.status)
    if (!succeeded(before)) continue
    ensure(before.status === 200 && showsAll(before.body, paths))
    ensure(after.body === before.body || showsAll(after.body, paths))
    observed++
  }
  ensure(observed > 0)
}
