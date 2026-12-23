import { joined } from './lexer.js'
import {
  modelOwner,
  parameterOwner,
  repeatedNames,
  type Signature,
  validatorHints,
} from './links.js'
import {
  annotationOf,
  declaration,
  type Declared,
  marker,
  pythonConstraints,
} from './python-fields.js'
import type { PythonClass, PythonSource } from './python-model.js'
import type { PythonHandler } from './python-routes.js'
import type { Location, ValidatorHint } from './types.js'

const locations = new Map<string, Location>([
  ['Query', 'query'],
  ['Path', 'path'],
  ['Body', 'body'],
])
const validatorDecorators = /^(?:field_validator|model_validator|validator|root_validator)$/u

interface Model {
  declared: PythonClass
  unverified: boolean
}

function usesField(declared: PythonClass) {
  return declared.body.some((line) => line.tokens.some((token) => token.text === 'Field'))
}

function findModels(source: PythonSource) {
  const models = new Map<string, Model>()
  for (const declared of source.classes) {
    const known = declared.bases.find((base) => base === 'BaseModel' || models.has(base))
    if (!known && !(declared.bases.length && usesField(declared))) continue
    const unverified = !known || (models.get(known)?.unverified ?? false)
    models.set(declared.name, { declared, unverified })
  }
  return models
}

function markerOf(param: Declared) {
  const call = marker(param.initial) ?? annotationOf(param.annotation).markers[0]
  return { call, kind: call?.callee.split('.').at(-1) ?? '' }
}

/** Name the model a handler parameter declares literally, with its request location. */
function signature(
  param: Declared,
  handler: PythonHandler,
  models: ReadonlyMap<string, Model>,
): Signature[] {
  const core = annotationOf(param.annotation).core
  const [type] = core
  if (core.length !== 1 || !type || !models.has(type)) return []
  const { kind } = markerOf(param)
  if (kind && kind !== 'Body') return []
  return [{ type, use: { location: 'body', routes: handler.routes, ambiguity: [] } }]
}

function handlerSignatures(handler: PythonHandler, models: ReadonlyMap<string, Model>) {
  const found = handler.fn.params.flatMap((tokens) => {
    const param = declaration(tokens)
    return param ? signature(param, handler, models) : []
  })
  if (found.length < 2) return found
  return found.map((item) => ({
    ...item,
    use: { ...item.use, ambiguity: ['embedded-body'] },
  }))
}

function parameterHints(
  sourceId: string,
  handler: PythonHandler,
  models: ReadonlySet<string>,
): ValidatorHint[] {
  return handler.fn.params.flatMap((tokens) => {
    const param = declaration(tokens)
    const location = param && locations.get(markerOf(param).kind)
    if (!param || !location || models.has(annotationOf(param.annotation).core[0] ?? '')) return []
    const owner = parameterOwner(sourceId, param.name, location, handler.routes)
    return validatorHints(owner, pythonConstraints(param, models))
  })
}

function modelDoubts(model: Model) {
  const custom = model.declared.body.some(
    ({ tokens }) => tokens[0]?.text === '@' && validatorDecorators.test(joined(tokens.slice(1, 2))),
  )
  return [
    ...(model.unverified ? ['base-model-unverified'] : []),
    ...(custom ? ['custom-validator-present'] : []),
  ]
}

function modelFields(model: Model) {
  return model.declared.body.flatMap((line) => {
    const field = declaration(line.tokens)
    if (!field || field.name.startsWith('_') || field.name === 'model_config') return []
    return field.annotation[0]?.text === 'ClassVar' ? [] : [field]
  })
}

function modelHints(
  sourceId: string,
  model: Model,
  names: ReadonlySet<string>,
  { signatures, duplicated }: { signatures: Signature[]; duplicated: boolean },
): ValidatorHint[] {
  const doubts = modelDoubts(model)
  return modelFields(model).flatMap((field) => {
    const constraints = pythonConstraints(field, names).map((constraint) => ({
      ...constraint,
      ambiguity: [...constraint.ambiguity, ...doubts],
    }))
    const owned = { model: model.declared.name, field: field.name }
    return validatorHints(modelOwner(sourceId, owned, signatures, duplicated), constraints)
  })
}

/** Read Pydantic and FastAPI hints and link them through same-source signatures only. */
export function pythonValidators(
  sourceId: string,
  source: PythonSource,
  handlers: PythonHandler[],
): ValidatorHint[] {
  const models = findModels(source)
  const names = new Set(models.keys())
  const signatures = handlers.flatMap((handler) => handlerSignatures(handler, models))
  const repeated = repeatedNames(source.classes.map((declared) => declared.name))
  return [
    ...handlers.flatMap((handler) => parameterHints(sourceId, handler, names)),
    ...[...models.values()].flatMap((model) =>
      modelHints(sourceId, model, names, {
        signatures,
        duplicated: repeated.has(model.declared.name),
      }),
    ),
  ]
}
