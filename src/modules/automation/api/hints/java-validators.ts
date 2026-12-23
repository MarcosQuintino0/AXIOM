import { javaConstraints } from './java-constraints.js'
import type { JavaClass, JavaMember, JavaSource } from './java-model.js'
import type { JavaHandler } from './java-routes.js'
import { literalString } from './lexer.js'
import {
  modelOwner,
  parameterOwner,
  repeatedNames,
  type Signature,
  validatorHints,
} from './links.js'
import type { Location, ValidatorHint } from './types.js'

const bindings = new Map<string, Location>([
  ['RequestBody', 'body'],
  ['RequestParam', 'query'],
  ['PathVariable', 'path'],
  ['ModelAttribute', 'query'],
])

function binding(param: JavaMember) {
  return param.annotations.find((annotation) => bindings.has(annotation.name))
}

/** Name the model that a bound parameter declares literally in the signature. */
function signature(param: JavaMember, handler: JavaHandler): Signature[] {
  const bound = binding(param)
  if (bound?.name !== 'RequestBody' && bound?.name !== 'ModelAttribute') return []
  const words = param.type.map((token) => token.text)
  const collection = ['List', 'Set', 'Collection'].includes(words[0] ?? '')
  const type = collection ? words[2] : words.length === 1 ? words[0] : undefined
  if (!type) return []
  const activated = param.annotations.some((annotation) =>
    ['Valid', 'Validated'].includes(annotation.name),
  )
  const ambiguity = [
    ...(activated ? [] : ['validation-not-activated']),
    ...(collection ? ['collection-element'] : []),
  ]
  const location = bindings.get(bound.name) ?? 'unknown'
  return [{ type, use: { location, routes: handler.routes, ambiguity } }]
}

function parameterHints(sourceId: string, handler: JavaHandler, imports: string[]) {
  return handler.method.params.flatMap((param) => {
    const bound = binding(param)
    const declared = literalString(bound?.args.get('value') ?? bound?.args.get('name') ?? [])
    const location = bound ? (bindings.get(bound.name) ?? 'unknown') : 'unknown'
    const owner = parameterOwner(sourceId, declared ?? param.name, location, handler.routes)
    return validatorHints(owner, javaConstraints(param, imports))
  })
}

function modelHints(
  sourceId: string,
  model: JavaClass,
  source: JavaSource,
  { signatures, duplicated }: { signatures: Signature[]; duplicated: boolean },
) {
  return model.fields.flatMap((field) => {
    const constraints = javaConstraints(field, source.imports).map((constraint) => ({
      ...constraint,
      ambiguity: [
        ...constraint.ambiguity,
        ...(model.inherits ? ['inherited-fields-not-read'] : []),
      ],
    }))
    if (!constraints.length) return []
    const names = { model: model.name, field: field.name }
    return validatorHints(modelOwner(sourceId, names, signatures, duplicated), constraints)
  })
}

/** Read Bean Validation hints of a Java source and link them through same-source signatures. */
export function javaValidators(
  sourceId: string,
  source: JavaSource,
  handlers: JavaHandler[],
): ValidatorHint[] {
  const signatures = handlers.flatMap((handler) =>
    handler.method.params.flatMap((param) => signature(param, handler)),
  )
  const repeated = repeatedNames(source.classes.map((model) => model.name))
  return [
    ...handlers.flatMap((handler) => parameterHints(sourceId, handler, source.imports)),
    ...source.classes.flatMap((model) =>
      modelHints(sourceId, model, source, { signatures, duplicated: repeated.has(model.name) }),
    ),
  ]
}
