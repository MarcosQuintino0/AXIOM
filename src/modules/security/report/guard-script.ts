/**
 * qa-guard.mjs: preloaded with `node --import` before every node script of a proof. It is written
 * by the tool and fixed here. It makes the scope and the request budget hold at run time, whatever
 * the script does: each request URL must be inside the mission scope, redirects are never followed
 * and the total number of requests of one run is capped.
 */
import type { FindingsFile } from '../../../contracts/security.js'
import { canonicalCommand } from '../shell-grammar.js'
import type { BurstRules } from './burst-script.js'

export const GUARD_NAME = 'qa-guard.mjs'

/** True when any command of the file runs a node script, which the tool loads through the guard. */
export function usesGuard(file: FindingsFile): boolean {
  const commands = [
    ...file.preparacao.variaveis.map((item) => item.bash),
    ...file.achados.flatMap((item) => item.poc.passos.map((step) => step.comando ?? '')),
  ]
  return commands.some((command) => canonicalCommand(command).text.includes(GUARD_NAME))
}

const GUARD_HEAD = `import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'

`

const GUARD_BODY = `let used = 0

const refuse = (message) => {
  throw new Error('qa-guard: ' + message)
}

const inScope = (href) => {
  let url
  try {
    url = new URL(href)
  } catch {
    return false
  }
  const text = url.href
  const inside = scope.urls.some((base) => {
    const root = base.replace(/\\/+$/, '')
    return [root, root + '/', root + '?', root + '#'].some((head) => text === head || text.startsWith(head))
  })
  const excluded = scope.exclusoes.some((item) =>
    /^https?:/.test(item)
      ? text.startsWith(item)
      : url.pathname === item || url.pathname.startsWith(item.replace(/\\/+$/, '') + '/'),
  )
  return inside && !excluded
}

const check = (href) => {
  if (!inScope(href)) refuse('URL fora do escopo da missão: ' + href)
  used += 1
  if (used > scope.cap)
    refuse('mais de ' + scope.cap + ' requisições nesta execução; use qa seguranca rajada para volume')
}

const realFetch = globalThis.fetch
globalThis.fetch = (input, init = {}) => {
  check(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
  return realFetch(input, { ...init, redirect: 'manual' })
}

const target = (args, protocol) => {
  const first = args[0]
  if (typeof first === 'string' || first instanceof URL) return new URL(String(first)).href
  const options = first ?? {}
  const host = options.hostname ?? options.host ?? 'localhost'
  const port = options.port ? ':' + options.port : ''
  return (options.protocol ?? protocol) + '//' + host + port + (options.path ?? '/')
}

for (const [module, protocol] of [[http, 'http:'], [https, 'https:']]) {
  const request = module.request.bind(module)
  module.request = (...args) => {
    check(target(args, protocol))
    return request(...args)
  }
  module.get = (...args) => {
    const sent = module.request(...args)
    sent.end()
    return sent
  }
}
syncBuiltinESMExports()
`

/** The guard source for one mission: the scope and the request cap are written into it. */
export function guardScript(rules: BurstRules): string {
  const scope = {
    urls: rules.scope?.urls ?? [],
    exclusoes: rules.scope?.exclusoes ?? [],
    cap: Math.max(1, rules.cap),
  }
  return GUARD_HEAD + 'const scope = ' + JSON.stringify(scope) + '\n' + GUARD_BODY
}
