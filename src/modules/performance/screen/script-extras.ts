/** Parts of the screen script used to compare behaviour and to choose the profile. */

export type Perfil = 'computador' | 'celular'

export interface Conferencia {
  nome: string
  passos: unknown[]
}

export interface Estado {
  nome: string
  api: string
  status?: number
  corpo?: unknown
  atraso_ms?: number
  esperar: string
}

/** A change in the number of calls that the version under test makes on purpose. */
export interface ChamadaEsperada {
  /** "GET /path", optionally with the sorted query. */
  chamada: string
  de: number
  para: number
}

type Data = Record<string, unknown>

const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const unknown = (data: Data, allowed: readonly string[], at: string): string[] =>
  Object.keys(data)
    .filter((key) => !allowed.includes(key))
    .map((key) => `campo desconhecido: ${at}${key}`)

/** Step checker of `entrar`, injected so both lists obey the same rules. */
export type StepCheck = (step: unknown, at: string) => string[]

function checkProblems(value: unknown, at: string, step: StepCheck): string[] {
  if (!isData(value)) return [`${at} precisa ser um objeto`]
  const problems = unknown(value, ['nome', 'passos'], at + '.')
  if (!isText(value.nome)) problems.push(`${at}.nome precisa ser um texto preenchido`)
  if (!Array.isArray(value.passos) || !value.passos.length)
    return [...problems, `${at}.passos precisa ser uma lista de ações`]
  return [...problems, ...value.passos.flatMap((item, i) => step(item, `${at}.passos[${i}]`))]
}

const STATE_FIELDS = ['nome', 'api', 'status', 'corpo', 'atraso_ms', 'esperar']

function optionalNumberProblems(value: Data, at: string): string[] {
  const problems: string[] = []
  const { status, atraso_ms: delay } = value
  if (
    status !== undefined &&
    !(Number.isInteger(status) && Number(status) >= 100 && Number(status) < 600)
  )
    problems.push(`${at}.status precisa ser um código HTTP`)
  if (delay !== undefined && !(typeof delay === 'number' && delay > 0 && delay <= 60_000))
    problems.push(`${at}.atraso_ms precisa ser um número de 1 a 60000`)
  if (status === undefined && delay === undefined && value.corpo === undefined)
    problems.push(`${at} precisa de status, corpo ou atraso_ms`)
  return problems
}

function stateProblems(value: unknown, at: string): string[] {
  if (!isData(value)) return [`${at} precisa ser um objeto`]
  const problems = unknown(value, STATE_FIELDS, at + '.')
  if (!isText(value.nome)) problems.push(`${at}.nome precisa ser um texto preenchido`)
  if (!isText(value.api) || !/^GET \/\S*$/.test(value.api))
    problems.push(`${at}.api precisa ser uma leitura, como "GET /api/v1/orders"`)
  if (!isText(value.esperar)) problems.push(`${at}.esperar precisa ser um seletor`)
  return [...problems, ...optionalNumberProblems(value, at)]
}

function expectedCallProblems(value: unknown, at: string): string[] {
  if (!isData(value)) return [`${at} precisa ser um objeto`]
  const problems = unknown(value, ['chamada', 'de', 'para'], at + '.')
  if (!isText(value.chamada) || !/^[A-Z]+ \/\S*$/.test(value.chamada))
    problems.push(`${at}.chamada precisa ser método e caminho, como "GET /api/v1/orders"`)
  const count = (item: unknown) => Number.isInteger(item) && Number(item) >= 0
  if (!count(value.de) || !count(value.para) || value.de === value.para)
    problems.push(`${at} precisa de "de" e "para", inteiros e diferentes`)
  return problems
}

/** Problems of `perfil`, `conferir`, `estados` and `chamadas_esperadas`. */
export function extraProblems(data: Data, step: StepCheck): string[] {
  const { perfil, conferir = [], estados = [] } = data
  const problems: string[] = []
  if (perfil !== undefined && perfil !== 'computador' && perfil !== 'celular')
    problems.push('perfil precisa ser "computador" ou "celular"')
  if (!Array.isArray(conferir)) problems.push('conferir precisa ser uma lista')
  else problems.push(...conferir.flatMap((item, i) => checkProblems(item, `conferir[${i}]`, step)))
  if (!Array.isArray(estados)) problems.push('estados precisa ser uma lista')
  else problems.push(...estados.flatMap((item, i) => stateProblems(item, `estados[${i}]`)))
  const { chamadas_esperadas: calls = [] } = data
  if (!Array.isArray(calls)) problems.push('chamadas_esperadas precisa ser uma lista')
  else
    problems.push(
      ...calls.flatMap((item, i) => expectedCallProblems(item, `chamadas_esperadas[${i}]`)),
    )
  return problems
}
