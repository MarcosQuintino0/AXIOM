import { isDeepStrictEqual } from 'node:util'

import { isRecord as isObject } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'

export type Domains = Map<string, unknown[]>

const identifier = /^[a-zA-Z][\w-]{0,47}$/

/** Use one identifier grammar for scenario, check, capture and parameter names. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && identifier.test(value)

/** Sort object keys throughout a value to produce stable JSON. */
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObject(value))
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  return value
}

function validateUrl(value: unknown, origin: URL) {
  let url: URL | undefined
  try {
    if (typeof value === 'string' && value.length) url = new URL(value, origin)
  } catch {
    /* Report the scoped error below. */
  }
  check(
    url &&
      url.protocol === origin.protocol &&
      url.origin === origin.origin &&
      !url.username &&
      !url.password,
    'URL fora da origem local da missão',
  )
}

function isParameterToken(value: unknown): value is Record<string, unknown> & { $param: unknown } {
  return isObject(value) && Object.hasOwn(value, '$param')
}

/** Substitute only declared parameter tokens, preserving literal subtrees. */
export function substitute(value: unknown, params: Map<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((item) => substitute(item, params))
  if (!isObject(value)) return value
  if (isParameterToken(value)) {
    const { $param: name, $transform: transform } = value
    check(
      Object.keys(value).every((key) => ['$param', '$transform'].includes(key)) &&
        typeof name === 'string' &&
        params.has(name),
      `Parâmetro desconhecido ou inválido: ${name}`,
    )
    const input = params.get(name)
    if (transform === undefined) return input
    check(
      transform === 'reverse' && Array.isArray(input),
      'reverse requer um parâmetro com valores que sejam listas',
    )
    return input.toReversed()
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, substitute(item, params)]),
  )
}

/** Verify every transformed value in each referenced domain before running a scenario. */
export function validateTemplate(value: unknown, domains: Domains) {
  if (Array.isArray(value)) {
    for (const item of value) validateTemplate(item, domains)
  } else if (isParameterToken(value)) {
    const name = value.$param
    const domain = typeof name === 'string' ? domains.get(name) : undefined
    check(typeof name === 'string' && domain, `Parâmetro desconhecido ou inválido: ${value.$param}`)
    for (const item of domain) substitute(value, new Map([[name, item]]))
  } else if (isObject(value)) {
    for (const item of Object.values(value)) validateTemplate(item, domains)
  }
}

/** Verify that every possible URL remains on the mission origin. */
export function validateStepUrl(value: unknown, domains: Domains, origin: URL) {
  if (!isParameterToken(value)) return validateUrl(value, origin)
  const name = value.$param
  const domain = typeof name === 'string' ? domains.get(name) : undefined
  check(typeof name === 'string' && domain, 'Parâmetro de URL desconhecido')
  for (const candidate of domain)
    validateUrl(substitute(value, new Map([[name, candidate]])), origin)
}

/** Freeze the parameter order used for index vectors and reject ambiguous values. */
export function parameterDomains(id: string, parameters: unknown): Domains {
  check(isObject(parameters), `parameters deve ser um objeto em ${id}`)
  const domains = new Map<string, unknown[]>()
  for (const name of Object.keys(parameters).sort()) {
    const values = parameters[name]
    check(
      isId(name) && Array.isArray(values) && values.length,
      `Informe domínio de ${name} em ${id}`,
    )
    const domain: unknown[] = values
    domains.set(name, domain)
    check(
      domain.every(
        (value, index) => domain.findIndex((other) => isDeepStrictEqual(other, value)) === index,
      ),
      `Domínio com valores repetidos: ${name} em ${id}`,
    )
  }

  return domains
}

/** Translate a complete control assignment into a vector of parameter indices. */
export function controlIndices(id: string, domains: Domains, rawControl: unknown) {
  if (rawControl === undefined) return undefined
  check(
    isObject(rawControl) && Object.keys(rawControl).length === domains.size,
    `Informe todos os parâmetros do controle em ${id}`,
  )
  return Array.from(domains, ([name, values]) => {
    const index = values.findIndex((value) => isDeepStrictEqual(value, rawControl[name]))
    check(
      Object.hasOwn(rawControl, name) && index !== -1,
      `Controle fora do domínio de ${name} em ${id}`,
    )
    return index
  })
}
