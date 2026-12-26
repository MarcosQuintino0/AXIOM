import { sha256 } from '../missions/store.js'
import type { FieldChange, ScreenField, Step, TestSpec } from './model.js'

const typedNote = 'Avisar João às 9h · portão três'

/**
 * Original automation of the synthetic screens. The balance test still uses the field name of
 * screen 41. The search test is right, and the product breaks the rule.
 */
const originals: readonly TestSpec[] = [
  {
    id: 'saldo-apos-cancelamento',
    title: 'Saldo zerado após o cancelamento',
    file: 'venda/cancelamento.json',
    rule: { id: 'FIN-024', text: 'O saldo deve refletir o estorno efetivamente confirmado.' },
    truth: 'balance',
    trigger: 'cancelar',
    steps: [
      { id: 'abrir', action: 'open', screen: 'sale' },
      { id: 'cancelar', action: 'click', field: 'cancelar-venda' },
      { id: 'conferir', action: 'expect', field: 'saldo-venda', expected: 'R$ 0' },
    ],
  },
  {
    id: 'busca-sem-diferenciar-letras',
    title: 'Busca ignora maiúsculas e minúsculas',
    file: 'pedidos/busca.json',
    rule: { id: 'BUS-002', text: 'A busca ignora a diferença entre maiúsculas e minúsculas.' },
    truth: 'search',
    trigger: 'preencher',
    steps: [
      { id: 'abrir', action: 'open', screen: 'orders' },
      { id: 'preencher', action: 'fill', field: 'texto-busca', value: 'portaria' },
      { id: 'buscar', action: 'click', field: 'buscar-pedidos' },
      { id: 'conferir', action: 'expect', field: 'pedidos-encontrados', expected: '1' },
    ],
  },
  {
    id: 'observacao-preservada',
    title: 'Observação preservada depois de salvar',
    file: 'venda/observacao.json',
    rule: { id: 'OBS-001', text: 'A observação é guardada como foi digitada.' },
    truth: 'note',
    trigger: 'preencher',
    steps: [
      { id: 'abrir', action: 'open', screen: 'sale' },
      { id: 'preencher', action: 'fill', field: 'observacao', value: typedNote },
      { id: 'salvar', action: 'click', field: 'salvar-observacao' },
      { id: 'conferir', action: 'expect', field: 'observacao-salva', expected: typedNote },
    ],
  },
]

/** The original suite. Each call gives a copy, so no caller can reach the original. */
export const suite = (): TestSpec[] => structuredClone([...originals])

/** SHA-256 of a specification. */
export const digestOf = (spec: TestSpec) => sha256(JSON.stringify(spec))

const screens = { sale: 'venda', orders: 'pedidos' }

/** One step, in the words shown to a person. */
export function stepText(step: Step): string {
  if (step.action === 'open') return `Abrir a tela de ${screens[step.screen]}`
  if (step.action === 'click') return `Clicar em "${step.field}"`
  if (step.action === 'fill') return `Preencher "${step.field}" com "${step.value}"`
  return `Conferir se "${step.field}" mostra "${step.expected}"`
}
/** The whole test, one line for each step. */
export const specLines = (spec: TestSpec) => spec.steps.map(stepText)

/** The last step compares, so its expected value is the one of the whole test. */
export function comparison(spec: TestSpec) {
  const last = spec.steps.at(-1)
  if (last?.action !== 'expect') throw new Error('The last step must compare a field')
  return last
}

type Copy = { spec: TestSpec; refusal: '' } | { spec: undefined; refusal: string }
const refuse = (refusal: string): Copy => ({ spec: undefined, refusal })

/**
 * Apply the only permitted change, replacing the field of one step, on a copy in memory. The
 * expected value, the rule and the number of steps cannot change.
 */
export function changedCopy(spec: TestSpec, change: FieldChange, fields: ScreenField[]): Copy {
  const copy = structuredClone(spec)
  const step = copy.steps.find((item) => item.id === change.step)
  if (!step || step.action === 'open') return refuse('O passo indicado não usa um campo da tela.')
  if (step.field !== change.from) return refuse('O campo atual informado não é o do teste.')
  if (!/^[a-z][a-z0-9-]{0,59}$/.test(change.to)) return refuse('O campo novo tem formato inválido.')
  if (change.to === change.from) return refuse('O campo novo é igual ao atual.')
  if (fields.filter((field) => field.id === change.to).length !== 1)
    return refuse('O campo novo não aparece uma única vez na tela.')
  step.field = change.to
  return { spec: copy, refusal: '' }
}

/** The specification without its trigger, used to prove that the check still sees an error. */
export function withoutTrigger(spec: TestSpec): TestSpec {
  const copy = structuredClone(spec)
  copy.steps = copy.steps.filter((step) => step.id !== spec.trigger)
  return copy
}
