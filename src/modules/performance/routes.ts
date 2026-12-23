import { type JavaFile, type JavaMethod } from './java.js'

export interface Route {
  metodo: string
  caminho: string
  arquivo: string
  linha: number
  handler: string
}

const MAPPING = /@(Get|Post|Put|Patch|Delete|Request)Mapping\b(\s*\(([^)]*)\))?/

function pathOf(args: string): string {
  const named = /(?:value|path)\s*=\s*\{?\s*"([^"]*)"/.exec(args)
  return named?.[1] ?? /^\s*\{?\s*"([^"]*)"/.exec(args)?.[1] ?? ''
}

function join(base: string, path: string): string {
  const full = `/${base}/${path}`.replace(/\/{2,}/g, '/')
  return full.length > 1 ? full.replace(/\/$/, '') : full
}

/** Path declared on the class itself, above the class keyword. */
function classPath(file: JavaFile): string {
  const at = file.code.findIndex((text) => /\bclass\s+\w+/.test(text))
  const header = file.lines.slice(0, at + 1).join('\n')
  return pathOf(MAPPING.exec(header)?.[3] ?? '')
}

function routeOf(file: JavaFile, method: JavaMethod, base: string): Route | undefined {
  const match = MAPPING.exec(method.annotations)
  if (!match) return undefined
  const args = match[3] ?? ''
  const verb =
    match[1] === 'Request' ? (/RequestMethod\.(\w+)/.exec(args)?.[1] ?? 'GET') : (match[1] ?? 'GET')
  return {
    metodo: verb.toUpperCase(),
    caminho: join(base, pathOf(args)),
    arquivo: file.path,
    linha: method.line,
    handler: method.name,
  }
}

/** Spring MVC routes of one controller. */
export function springRoutes(file: JavaFile): Route[] {
  if (!/@(?:Rest)?Controller\b/.test(file.lines.join('\n'))) return []
  const base = classPath(file)
  return file.methods.flatMap((method) => routeOf(file, method, base) ?? [])
}
