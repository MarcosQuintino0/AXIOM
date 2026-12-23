import { randomUUID } from 'node:crypto'

/** File with the requests used for equivalence and diagnosis. */
export interface ProbeRequest {
  metodo: string
  caminho: string
  usuario?: string
  corpo?: unknown
  /** Extra headers. `{{unico}}` becomes a new identifier in each call. */
  cabecalhos?: Record<string, string>
}

export interface ProbeLogin {
  caminho: string
  corpo: unknown
  campo_token: string
}

export interface ProbeFile {
  usuarios: Record<string, ProbeLogin>
  requisicoes: ProbeRequest[]
  /** Volatile fields left out of the comparison, as paths such as "content[].updatedAt". */
  ignorar: string[]
}

type Data = Record<string, unknown>
const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isPath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')

function loginOf(name: string, value: unknown, problems: string[]): ProbeLogin {
  const data = isData(value) ? value : {}
  if (!isPath(data.caminho)) problems.push(`usuarios.${name}.caminho precisa começar com "/"`)
  if (typeof data.campo_token !== 'string') problems.push(`usuarios.${name}.campo_token ausente`)
  return {
    caminho: String(data.caminho),
    corpo: data.corpo,
    campo_token: String(data.campo_token),
  }
}

/** Credentials come from `usuarios`, never from a header written in the file. */
const RESERVED = /^(authorization|proxy-authorization|cookie|host|content-length)$/i

function headersOf(value: unknown, at: string, problems: string[]): Record<string, string> {
  const entries = isData(value) ? Object.entries(value) : []
  if (!isData(value) || !entries.every(([, item]) => typeof item === 'string'))
    problems.push(`${at}.cabecalhos precisa ser um objeto de textos`)
  const reserved = entries.find(([name]) => RESERVED.test(name))
  if (reserved) problems.push(`${at}.cabecalhos não aceita ${reserved[0]}; use usuarios para login`)
  return Object.fromEntries(entries.map(([name, item]) => [name, String(item)]))
}

function requestOf(value: unknown, index: number, users: Data, problems: string[]): ProbeRequest {
  const data = isData(value) ? value : {}
  const at = `requisicoes[${index}]`
  const metodo = typeof data.metodo === 'string' ? data.metodo.toUpperCase() : 'GET'
  if (!isPath(data.caminho)) problems.push(at + '.caminho precisa começar com "/"')
  const usuario = typeof data.usuario === 'string' ? data.usuario : undefined
  if (usuario && !Object.hasOwn(users, usuario))
    problems.push(`${at}.usuario não declarado em usuarios: ${usuario}`)
  return {
    metodo,
    caminho: String(data.caminho),
    ...(usuario ? { usuario } : {}),
    ...(data.corpo === undefined ? {} : { corpo: data.corpo }),
    ...(data.cabecalhos === undefined
      ? {}
      : { cabecalhos: headersOf(data.cabecalhos, at, problems) }),
  }
}

/** Validate the requests file, listing every problem. */
export function parseProbeFile(value: unknown): ProbeFile {
  if (!isData(value) || !Array.isArray(value.requisicoes) || !value.requisicoes.length)
    throw new Error('O arquivo de requisições precisa de uma lista "requisicoes"')
  const problems: string[] = []
  const users = isData(value.usuarios) ? value.usuarios : {}
  const ignorar = value.ignorar ?? []
  if (!Array.isArray(ignorar) || !ignorar.every((item) => typeof item === 'string'))
    problems.push('ignorar precisa ser uma lista de caminhos de campos')
  const file: ProbeFile = {
    usuarios: Object.fromEntries(
      Object.entries(users).map(([name, item]) => [name, loginOf(name, item, problems)]),
    ),
    requisicoes: value.requisicoes.map((item, index) => requestOf(item, index, users, problems)),
    ignorar: Array.isArray(ignorar) ? ignorar.map(String) : [],
  }
  if (problems.length) throw new Error('Requisições inválidas:\n- ' + problems.join('\n- '))
  return file
}

/** True when the request is the API under test, for example "GET /orders". */
export function matchesApi(request: ProbeRequest, api: string): boolean {
  const [method = '', path = ''] = api.trim().split(/\s+/)
  const route = path.replace(/\/$/, '').replace(/[.*+?^$()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(route.replace(/\{[^}]*\}/g, '[^/]+') + '/?$')
  return (
    request.metodo === method.toUpperCase() && pattern.test(request.caminho.split('?')[0] ?? '')
  )
}

/** A requests file that never calls the measured API proves nothing about it. */
export function requireApiRequest(file: ProbeFile, api: string): void {
  if (!file.requisicoes.some((item) => matchesApi(item, api)))
    throw new Error(
      `Nenhuma requisição do arquivo de --equivalencia casa com --api "${api}". Inclua uma chamada dessa API.`,
    )
}

/** Headers of one call, with a new identifier wherever `{{unico}}` was written. */
export function callHeaders(item: ProbeRequest): Record<string, string> {
  return Object.fromEntries(
    Object.entries(item.cabecalhos ?? {}).map(([name, value]) => [
      name,
      value.replaceAll('{{unico}}', () => randomUUID()),
    ]),
  )
}

/** Replace ${NAME} in every text of the login body with the environment variable. */
export function expandVariables(value: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof value === 'string')
    return value.replace(/\$\{(\w+)\}/g, (_, name: string) => {
      const found = env[name]
      if (found === undefined) throw new Error('Variável de ambiente não definida: ' + name)
      return found
    })
  if (Array.isArray(value)) return value.map((item) => expandVariables(item, env))
  if (!isData(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, expandVariables(item, env)]),
  )
}
