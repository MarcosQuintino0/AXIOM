import { type Risk, type Trait, TRAITS } from '../../risk/families.js'
import type { Operation } from '../../risk/input.js'
import type { Requirement } from '../model.js'
import type { RiskSignal } from './model.js'
import type { OperationGroup } from './union.js'

const HIGH_TRAITS: readonly Trait[] = [
  'deletes',
  'calculation',
  'rounding',
  'multi-tenant',
  'roles',
  'concurrent',
]
const MEDIUM_TRAITS: readonly Trait[] = [
  'writes',
  'stateful',
  'asynchronous',
  'repeatable',
  'date-or-timezone',
  'recoverable-failure',
]
const WRITES = ['POST', 'PUT', 'PATCH']
const WORDS =
  /cancel|estorn|reembols|refund|exclu|delet|remov|pagar|pagamento|payment|transfer|saldo|aprov|approv/giu

export interface SignalInput {
  group: OperationGroup
  entries: Operation[]
  requirements: Requirement[]
  /** Distinct risk-file operations that depend on this one. */
  dependents: number
}

const signal = (code: string, level: Risk | null, justification: string): RiskSignal => ({
  code,
  level,
  justification,
})

/** Method of the endpoint, or the one declared in the risk file when there is no endpoint. */
function methodOf({ group, entries }: Pick<SignalInput, 'group' | 'entries'>) {
  const found = group.endpoint?.split(' ')[0] ?? entries.find(({ method }) => method)?.method
  return found?.toUpperCase() ?? null
}

function methodSignals(method: string | null): RiskSignal[] {
  if (method === 'DELETE')
    return [signal('method-delete', 'high', 'O método DELETE remove recursos.')]
  if (method && WRITES.includes(method))
    return [signal('method-write', 'medium', `O método ${method} pode alterar dados.`)]
  if (method === 'GET' || method === 'HEAD')
    return [signal('method-read', 'low', `Leitura inferida somente pelo método ${method}.`)]
  return []
}

function pathSignals({ group }: SignalInput, method: string | null): RiskSignal[] {
  const path = group.endpoint?.split(' ')[1] ?? ''
  const words = [...new Set([...path.matchAll(WORDS)].map(([word]) => word.toLowerCase()))].sort()
  const action = method !== null && WRITES.includes(method) && /\/(?:\{|:)[^/]*\/[^/{:]/u.test(path)
  return [
    ...(action
      ? [signal('path-item-action', 'medium', 'O caminho aciona um recurso já existente.')]
      : []),
    ...words.map((word) =>
      signal(
        'path-word',
        null,
        `Sinal fraco: o caminho contém "${word}". Confirme com a regra se a ação é sensível.`,
      ),
    ),
  ]
}

type Hints = OperationGroup['discovered'][number]['sources'][number]['constraints']

function hasNumber(hints: Hints) {
  const fields = [
    ...(hints?.operationParameters ?? []),
    ...(hints?.body?.fields ?? []),
    ...(hints?.operationParameters.flatMap((item) => ('fields' in item ? item.fields : [])) ?? []),
  ]
  return fields.some(
    (field) => 'type' in field && (field.type === 'number' || field.type === 'integer'),
  )
}

function contractSignals({ group }: SignalInput, method: string | null): RiskSignal[] {
  const hints = group.discovered.flatMap(({ sources }) => sources.map((item) => item.constraints))
  const codes = new Set(hints.flatMap((item) => item?.responseCodes ?? []))
  const answer = (status: string, code: string, text: string) =>
    codes.has(status) ? [signal(code, 'medium', text)] : []
  const numeric = method !== null && WRITES.includes(method) && hints.some(hasNumber)
  return [
    ...answer('202', 'response-accepted', 'O contrato declara resposta 202: processa depois.'),
    ...answer('403', 'response-denied', 'O contrato declara resposta 403: há controle de acesso.'),
    ...answer('409', 'response-conflict', 'O contrato declara resposta 409: há conflito possível.'),
    ...(numeric
      ? [signal('numeric-input', 'medium', 'O contrato recebe número em uma escrita.')]
      : []),
  ]
}

const CRITERION = { high: 'alto', medium: 'médio', low: 'baixo' } as const

function criterionSignals({ group }: SignalInput): RiskSignal[] {
  const levels = new Set(
    group.discovered.flatMap(({ criteria }) => criteria.map(({ risk }) => risk)),
  )
  return (['high', 'medium', 'low'] as const)
    .filter((level) => levels.has(level))
    .map((level) =>
      signal(
        'criterion-' + level,
        level,
        `O mapa de produto declara risco ${CRITERION[level]} em um critério.`,
      ),
    )
}

function traitSignals({ entries }: SignalInput): RiskSignal[] {
  const traits = [...new Set(entries.flatMap((entry) => entry.traits))].sort()
  const group = (list: readonly Trait[], code: string, level: Risk) => {
    const found = traits.filter((trait) => list.includes(trait)).map((trait) => TRAITS[trait][0])
    return found.length
      ? [signal(code, level, `Traços declarados: ${found.join(', ').toLowerCase()}.`)]
      : []
  }
  const effects = entries.flatMap((entry) => entry.effects).filter(({ required }) => required)
  return [
    ...group(HIGH_TRAITS, 'trait-high', 'high'),
    ...group(MEDIUM_TRAITS, 'trait-medium', 'medium'),
    ...(effects.length
      ? [signal('required-effect', 'medium', `${effects.length} efeito(s) obrigatório(s).`)]
      : []),
  ]
}

function proofSignals({ entries, requirements, dependents }: SignalInput): RiskSignal[] {
  const rules = new Set([
    ...requirements.map((item) => item.rule),
    ...entries.flatMap((entry) => entry.rules.map(({ code }) => code)),
  ])
  const count = (test: (item: Requirement) => unknown) => requirements.filter(test).length
  const guarded = count((item) => item.protects)
  const critical = count((item) => item.critical)
  const many = dependents >= 3
  return [
    ...(guarded
      ? [signal('protected-requirement', 'high', `${guarded} requisito(s) protegem regressão.`)]
      : []),
    ...(critical
      ? [signal('critical-requirement', 'high', `${critical} requisito(s) marcados como críticos.`)]
      : []),
    ...(rules.size ? [signal('linked-rule', 'medium', `${rules.size} regra(s) ligada(s).`)] : []),
    ...(dependents
      ? [
          signal(
            many ? 'many-dependents' : 'dependents',
            many ? 'high' : 'medium',
            `${dependents} operação(ões) do risco dependem desta.`,
          ),
        ]
      : []),
  ]
}

/** Declared and structural signals of one operation, in a stable order. */
export function signalsOf(input: SignalInput): RiskSignal[] {
  const method = methodOf(input)
  return [
    ...methodSignals(method),
    ...pathSignals(input, method),
    ...contractSignals(input, method),
    ...criterionSignals(input),
    ...traitSignals(input),
    ...proofSignals(input),
  ]
}
