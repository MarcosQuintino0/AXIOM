import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { strictJson } from '../json.js'
import { PLAN_FILE } from './files.js'

const CASE_KINDS = [
  'positivo',
  'negativo',
  'limite',
  'permissao',
  'erro',
  'estado',
  'consistencia',
] as const
const RISKS = ['critico', 'comum'] as const
const SOURCE_KINDS = ['documento', 'chamado', 'pedido', 'resposta'] as const

export interface PlanSource {
  id: string
  tipo: (typeof SOURCE_KINDS)[number]
  arquivo: string
}
interface PlanRule {
  id: string
  texto: string
  fonte: string
  trecho: string
}
interface PlanCase {
  id: string
  regra: string
  tipo: (typeof CASE_KINDS)[number]
  risco: (typeof RISKS)[number]
}
interface PlanQuestion {
  id: string
  duvida: string
  impacto: string
  /** Cases whose result depends on the answer. The check only accepts an empty list. */
  casosQueMudam: string[]
  regra?: string
}
interface PlanDefect {
  id: string
  casos: string[]
  esperado: string
  observado: string
}
interface AcceptedSabotage {
  casos: string[]
  sabotagens: string[]
  motivo: string
}
export interface Plan {
  schema: 1
  sistema: string
  fontes: PlanSource[]
  regras: PlanRule[]
  casos: PlanCase[]
  perguntas: PlanQuestion[]
  defeitos: PlanDefect[]
  semTeste: { regra: string; motivo: string }[]
  sabotagemAceita: AcceptedSabotage[]
}

type Shape = Record<string, 'text' | 'texts' | 'optional' | readonly string[]>

const SHAPES: Record<string, Shape> = {
  fontes: { id: 'text', tipo: SOURCE_KINDS, arquivo: 'text' },
  regras: { id: 'text', texto: 'text', fonte: 'text', trecho: 'text' },
  casos: { id: 'text', regra: 'text', tipo: CASE_KINDS, risco: RISKS },
  perguntas: {
    id: 'text',
    duvida: 'text',
    impacto: 'text',
    casosQueMudam: 'texts',
    regra: 'optional',
  },
  defeitos: { id: 'text', casos: 'texts', esperado: 'text', observado: 'text' },
  semTeste: { regra: 'text', motivo: 'text' },
  sabotagemAceita: { casos: 'texts', sabotagens: 'texts', motivo: 'text' },
}

const filled = (value: unknown) => typeof value === 'string' && value.trim() !== ''

function matches(value: unknown, kind: Shape[string]) {
  if (kind === 'text') return filled(value)
  if (kind === 'optional') return value === undefined || filled(value)
  if (kind === 'texts') return Array.isArray(value) && value.every(filled)
  return typeof value === 'string' && kind.includes(value)
}

function checkItem(item: unknown, list: string, index: number) {
  const shape = SHAPES[list] ?? {}
  const where = `${list}[${index}]`
  check(isRecord(item), `${where} must be an object`)
  const extra = Object.keys(item).find((key) => !Object.hasOwn(shape, key))
  check(!extra, `${where} has the unknown field "${extra}"`)
  for (const [field, kind] of Object.entries(shape)) {
    const expected = typeof kind === 'string' ? kind : kind.join('|')
    check(matches(item[field], kind), `${where}.${field} is invalid (expected ${expected})`)
  }
}

function isPlan(value: unknown): value is Plan {
  check(isRecord(value), 'The plan must be a JSON object')
  check(value.schema === 1, 'The plan needs "schema": 1')
  check(filled(value.sistema), 'The plan needs "sistema"')
  const known = new Set(['schema', 'sistema', ...Object.keys(SHAPES)])
  const extra = Object.keys(value).find((key) => !known.has(key))
  check(!extra, `Unknown plan field "${extra}"`)
  for (const list of Object.keys(SHAPES)) {
    const items = value[list]
    check(Array.isArray(items), `The plan needs the list "${list}"`)
    items.forEach((item, index) => checkItem(item, list, index))
  }
  return true
}

/** Read the plan and reject anything outside its closed shape. */
export function readPlan(suite: string): Plan {
  const value = strictJson(readFileSync(join(suite, PLAN_FILE), 'utf8'))
  check(isPlan(value), 'Invalid plan')
  return value
}
