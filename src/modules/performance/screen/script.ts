import { expandVariables } from '../shared/variables.js'
import {
  type ChamadaEsperada,
  type Conferencia,
  type Estado,
  extraProblems,
  type Perfil,
} from './script-extras.js'

export type { ChamadaEsperada, Conferencia, Estado, Perfil } from './script-extras.js'

/** One action of the `entrar` list. */
export type Step =
  | { abrir: string }
  | { preencher: string; valor: string }
  | { clicar: string }
  | { esperar: string }

/** Screen script written by the user or the agent. Field names are user facing. */
export interface ScreenScript {
  nome: string
  api: string
  caminho: string
  visitas: number
  entrar: Step[]
  pronto: string
  esconder: string[]
  perfil: Perfil
  conferir: Conferencia[]
  estados: Estado[]
  chamadas_esperadas?: ChamadaEsperada[]
}

/** A script used to measure the whole screen does not need to name one API. */
export type MeasureScript = Omit<ScreenScript, 'api'> & { api?: string }

const DEFAULT_VISITS = 5
const MAX_VISITS = 10

type Data = Record<string, unknown>

const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

/** True for a path of the same site: "/x", never "//host" or a full address. */
const isPath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !/^\/[/\\]/.test(value)

const FIELDS = [
  'nome',
  'api',
  'caminho',
  'visitas',
  'entrar',
  'pronto',
  'esconder',
  'perfil',
  'conferir',
  'estados',
  'chamadas_esperadas',
]
const ACTIONS = ['abrir', 'preencher', 'clicar', 'esperar'] as const

function unknownFields(data: Data, allowed: readonly string[], at: string): string[] {
  return Object.keys(data)
    .filter((key) => !allowed.includes(key))
    .map((key) => `campo desconhecido: ${at}${key}`)
}

function stepProblems(value: unknown, at: string): string[] {
  if (!isData(value)) return [`${at} precisa ser um objeto`]
  const actions = ACTIONS.filter((name) => value[name] !== undefined)
  const action = actions[0]
  if (actions.length !== 1 || !action)
    return [`${at} precisa de uma ação só: abrir, preencher, clicar ou esperar`]
  const fill = action === 'preencher'
  const problems = unknownFields(value, fill ? [action, 'valor'] : [action], at + '.')
  if (!isText(value[action])) problems.push(`${at}.${action} precisa ser um texto preenchido`)
  if (action === 'abrir' && !isPath(value.abrir))
    problems.push(`${at}.abrir precisa ser um caminho do próprio site, começando com "/"`)
  if (fill && typeof value.valor !== 'string') problems.push(`${at}.valor precisa ser um texto`)
  return problems
}

function requiredProblems(data: Data, apiOptional: boolean): string[] {
  const problems: string[] = []
  if (!isText(data.nome)) problems.push('nome precisa ser um texto preenchido')
  if (apiOptional && data.api === undefined) {
    // The whole screen is measured, so no single API is named.
  } else if (!isText(data.api) || !/^(GET|HEAD|OPTIONS) \/\S*$/.test(data.api))
    problems.push('api precisa ser método de leitura e caminho, como "GET /api/v1/orders"')
  if (!isPath(data.caminho)) problems.push('caminho precisa começar com "/"')
  if (!isText(data.pronto))
    problems.push('pronto precisa ser o seletor que aparece com a tela carregada')
  return problems
}

function optionalProblems(data: Data): string[] {
  const { visitas = DEFAULT_VISITS, entrar = [], esconder = [] } = data
  const problems: string[] = []
  const count = Number(visitas)
  if (typeof visitas !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_VISITS)
    problems.push(`visitas precisa ser um número inteiro de 1 a ${MAX_VISITS}`)
  if (!Array.isArray(entrar)) problems.push('entrar precisa ser uma lista de ações')
  else problems.push(...entrar.flatMap((step, i) => stepProblems(step, `entrar[${i}]`)))
  if (!Array.isArray(esconder) || !esconder.every(isText))
    problems.push('esconder precisa ser uma lista de seletores')
  return problems
}

function parse(value: unknown, apiOptional: boolean): MeasureScript {
  if (!isData(value)) throw new Error('O roteiro da tela precisa ser um objeto JSON')
  const problems = [
    ...unknownFields(value, FIELDS, ''),
    ...requiredProblems(value, apiOptional),
    ...optionalProblems(value),
    ...extraProblems(value, stepProblems),
  ]
  if (problems.length) throw new Error('Roteiro de tela inválido:\n- ' + problems.join('\n- '))
  // type rationale: the checks above refused every unknown, missing or wrongly typed field.
  const data = value as unknown as ScreenScript
  return {
    ...data,
    visitas: data.visitas ?? DEFAULT_VISITS,
    entrar: data.entrar ?? [],
    esconder: data.esconder ?? [],
    perfil: data.perfil ?? 'computador',
    conferir: data.conferir ?? [],
    estados: data.estados ?? [],
  }
}

/** Strict parse of the screen script, listing every problem. */
export function parseScreenScript(value: unknown): ScreenScript {
  return parse(value, false) as ScreenScript
}

/** Same script, where the API is optional because the whole screen is measured. */
export function parseMeasureScript(value: unknown): MeasureScript {
  return parse(value, true)
}

/**
 * Replace ${NAME} in the values to type. The returned secrets exist only in memory and must
 * never be written or shown.
 */
export function expandScript(
  script: Pick<ScreenScript, 'entrar'>,
  env: NodeJS.ProcessEnv,
): { steps: Step[]; secrets: string[] } {
  const secrets: string[] = []
  const steps = script.entrar.map((step) => {
    if (!('preencher' in step)) return step
    for (const [, name = ''] of step.valor.matchAll(/\$\{(\w+)\}/g))
      if (env[name]) secrets.push(env[name])
    return { preencher: step.preencher, valor: String(expandVariables(step.valor, env)) }
  })
  return { steps, secrets }
}
