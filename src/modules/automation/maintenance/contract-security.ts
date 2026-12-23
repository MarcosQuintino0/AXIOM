import { isRecord } from '../../../contracts/record.js'
import { compareText, type Location, report, unionNames } from './contract-changes.js'
import { equivalent, type Side, stableText } from './contract-equal.js'
import type { Operation } from './contract-parameters.js'
import type { Context } from './contract-schema.js'

type Requirements = { options: string[]; schemes: string[]; mandatory: boolean }

function requirements(side: Side, { operation }: Operation): Requirements {
  const declared = operation.security ?? side.document.security ?? []
  const list: unknown[] = Array.isArray(declared) ? declared : [declared]
  const records = list.filter(isRecord)
  const options = list.map((option) => {
    if (!isRecord(option)) return stableText(option)
    const scopes = Object.entries(option).map(([name, values]): [string, unknown] => [
      name,
      Array.isArray(values) ? values.map((value) => stableText(value)).sort(compareText) : values,
    ])
    return stableText(Object.fromEntries(scopes))
  })
  return {
    options: [...new Set(options)].sort(compareText),
    schemes: unionNames(records.flatMap(Object.keys), []),
    mandatory: list.length > 0 && records.every((option) => Object.keys(option).length > 0),
  }
}

function schemeOf(side: Side, name: string): unknown {
  const { components } = side.document
  if (!isRecord(components) || !isRecord(components.securitySchemes)) return undefined
  const schemes = components.securitySchemes
  return Object.hasOwn(schemes, name) ? schemes[name] : undefined
}

/** Compare the effective authentication requirements and the schemes they use. */
export function compareSecurity(
  context: Context,
  before: Operation,
  after: Operation,
  at: Location,
): void {
  const previous = requirements(context.left, before)
  const next = requirements(context.right, after)
  if (stableText(previous.options) !== stableText(next.options)) {
    const imposed = !previous.mandatory && next.mandatory
    const detail = imposed
      ? 'A autenticação passou a ser exigida.'
      : 'As exigências de autenticação mudaram.'
    const risk = imposed ? 'breaking' : 'ambiguous'
    report(context.emit, at, { kind: 'security-changed', risk, detail })
    return
  }
  const changed = next.schemes.some(
    (name) =>
      !equivalent(context, {
        first: { scheme: schemeOf(context.left, name) },
        second: { scheme: schemeOf(context.right, name) },
      }),
  )
  if (changed) {
    const detail = 'Um esquema de autenticação mudou.'
    report(context.emit, at, { kind: 'security-changed', risk: 'ambiguous', detail })
  }
}
