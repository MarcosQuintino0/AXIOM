/*
 * What the approved rules of the synthetic product require after the steps of a case. It depends
 * on the closed language of steps and checks, never on a ticket, a version or a known defect.
 */
import type { CaseProgram, ProgramCheck, ProgramStep } from './agent-model.js'
import type { Evidence } from './model.js'
import { money } from './money.js'

export type CheckValue = ProgramCheck['expected']

/** One check after it was read in the laboratory. */
export interface CheckReading {
  label: string
  expected: string
  observed: string
  /** Whether the rules accept each value. Undefined means that they say nothing about it. */
  expectedAllowed: boolean | undefined
  observedAllowed: boolean | undefined
}

/** One sale as the rules want it at the end of the steps. */
interface Required {
  cents: number
  installments: number
  date: string
  note: string
  edited: boolean
  cancelled: boolean
  /** Cancellations asked, one after the other or at the same time. */
  requests: number
  receipts: number
}

/** Fold the letter case, which the product must ignore. */
export const folded = (value: string) => value.toLocaleLowerCase('pt-BR')

function requiredOf(steps: readonly ProgramStep[], sale: string): Required {
  const state: Required = {
    ...{ cents: 0, installments: 1, date: '', note: '' },
    ...{ edited: false, cancelled: false, requests: 0, receipts: 0 },
  }
  for (const step of steps.filter((entry) => entry.sale === sale)) {
    if (step.action === 'create-sale') {
      const { cents, installments, date } = step
      Object.assign(state, { cents, installments, date })
    } else if (step.action === 'edit-note') {
      state.note = step.note
      state.edited = true
    } else if (step.action === 'send-receipt') state.receipts += 1
    else {
      state.cancelled = true
      state.requests += step.simultaneous
    }
  }
  return state
}

/** The rules name what the history registers, but not the exact words of each line. */
function historyOf(state: Required, text: string): boolean | undefined {
  const wanted = folded(text)
  const registered = ['cancelamento', 'solicitação de estorno']
  if (wanted.length >= 5 && registered.some((name) => name.includes(wanted))) return state.cancelled
  const value = folded(money(state.cents))
  const isValue = wanted === value || wanted === value.replace('r$ ', '')
  return state.cancelled && isValue ? true : undefined
}

type Fixed = Exclude<ProgramCheck, { check: 'installments' }>

/** The only value that the rules accept, or undefined when they do not define one. */
function valueOf(check: Fixed, state: Required, id: string): CheckValue | undefined {
  switch (check.check) {
    case 'refund-count':
    case 'credit-count':
      return state.cancelled ? 1 : 0
    case 'refund-total':
      return state.cancelled ? state.cents : 0
    case 'balance':
      return state.cancelled ? 0 : state.cents
    case 'receipt-count':
      return state.receipts
    case 'sale-state':
      return state.cancelled ? 'cancelled' : 'paid'
    case 'note':
      return state.note
    case 'in-period':
      return check.from <= state.date && state.date <= check.to
    case 'found-by-search':
      return [state.note, id].some((entry) => folded(entry).includes(folded(check.text)))
    case 'history-contains':
      return historyOf(state, check.text)
  }
}

/** Build the judge of the values of one check. `id` is the number that the sale received. */
export function referenceOf(steps: readonly ProgramStep[], check: ProgramCheck, id = '') {
  const state = requiredOf(steps, check.sale)
  return (value: CheckValue): boolean | undefined => {
    if (check.check === 'installments')
      // The rule asks for the sum. It does not tell which installment takes the remainder.
      return (
        Array.isArray(value) &&
        value.length === state.installments &&
        value.reduce((sum, cents) => sum + cents, 0) === state.cents
      )
    const required = valueOf(check, state, id)
    return required === undefined ? undefined : value === required
  }
}

const differs = (reading: CheckReading) => reading.expected !== reading.observed

/** A difference proves a defect only when the rules accept one side and refuse the other. */
const provesDefect = (reading: CheckReading) =>
  differs(reading) && reading.expectedAllowed === true && reading.observedAllowed === false

const isWeak = (reading: CheckReading) =>
  differs(reading) ? !provesDefect(reading) : reading.expectedAllowed === false

function weakness({ label, expected, expectedAllowed }: CheckReading): string {
  if (expectedAllowed === false)
    return `${label}: o esperado "${expected}" não é o que as regras pedem.`
  if (expectedAllowed) return `${label}: as regras também aceitam o valor obtido.`
  return `${label}: as regras não definem esse resultado.`
}

/** Tell whether the comparison supports a conclusion, and which checks do not. */
export function supportOf(readings: CheckReading[]): Pick<Evidence, 'caution' | 'unsupported'> {
  const weak = readings.filter(isWeak)
  if (weak.length === 0) return {}
  const caution = `Verificação que não sustenta conclusão. ${weak.map(weakness).join(' ')}`
  return readings.some(provesDefect) ? { caution } : { caution, unsupported: true }
}

/** A check whose expected value the rules accept, with the sale as the steps left it. */
interface Shown {
  check: ProgramCheck
  state: Required
}
/** One condition of a sentence. Any case of the attempt may show it. */
interface Condition {
  /** What is missing while no case shows it, written for the person. */
  name: string
  shows: (shown: Shown) => boolean
}

const wholeRefund: Condition = {
  name: 'o valor integral de volta depois de um cancelamento',
  shows: ({ check, state }) =>
    state.cancelled && (check.check === 'refund-total' || check.check === 'balance'),
}
const refundAfter = (requests: number, name: string): Condition => ({
  name,
  shows: ({ check, state }) => check.check === 'refund-count' && state.requests >= requests,
})
const registered = (word: string, name: string): Condition => ({
  name,
  shows: ({ check, state }) =>
    check.check === 'history-contains' &&
    check.expected &&
    state.cancelled &&
    folded(check.text).includes(word),
})

/** Letters of the note that the search wrote in the other case, by what the note has. */
function searchedInOtherCase({ check, state }: Shown, noteHas: 'upper' | 'lower'): boolean {
  if (check.check !== 'found-by-search' || !check.expected) return false
  // A case-sensitive implementation can still find a later exact occurrence or a sale ID.
  if (state.note.includes(check.text) || /^v-?\d*$/i.test(check.text)) return false
  const start = folded(state.note).indexOf(folded(check.text))
  if (start < 0) return false
  return [...check.text].some((letter, index) => {
    const original = state.note.charAt(start + index)
    const isUpper = original !== folded(original)
    return letter !== original && isUpper === (noteHas === 'upper')
  })
}

/**
 * What has to be seen before a sentence of a rule may support an approval, by its words. The first
 * match wins. It never tells an agent what to test: it only limits what a success may claim.
 */
const demands: readonly (readonly [RegExp, readonly Condition[]])[] = [
  [
    /busca.*(maiúscul|minúscul)/i,
    [
      {
        name: 'uma busca em minúsculas por um trecho salvo em maiúsculas',
        shows: (shown) => searchedInOtherCase(shown, 'upper'),
      },
      {
        name: 'uma busca em maiúsculas por um trecho salvo em minúsculas',
        shows: (shown) => searchedInOtherCase(shown, 'lower'),
      },
    ],
  ],
  [
    /busca/i,
    [
      {
        name: 'uma busca que encontra a venda por um texto da observação',
        shows: ({ check, state }) =>
          check.check === 'found-by-search' &&
          check.expected &&
          folded(state.note).includes(folded(check.text)),
      },
    ],
  ],
  [
    /histórico.*valor/i,
    [
      {
        // The line of the sale has the same value, and no check reads one line alone.
        name: 'o valor na própria linha do estorno, que as verificações disponíveis não separam',
        shows: () => false,
      },
    ],
  ],
  [
    /histórico/i,
    [
      registered('cancel', 'o cancelamento no histórico'),
      registered('estorn', 'a solicitação de estorno no histórico'),
    ],
  ],
  [
    /editar.*saldo|saldo.*edição/i,
    [
      {
        name: 'o saldo de uma venda que foi editada',
        shows: ({ check, state }) => check.check === 'balance' && state.edited,
      },
    ],
  ],
  [
    /saldo|extrato/i,
    [
      {
        name: 'o saldo de uma venda cancelada',
        shows: ({ check, state }) => check.check === 'balance' && state.cancelled,
      },
    ],
  ],
  [
    /comprovante/i,
    [
      {
        name: 'um comprovante depois de um único pedido de envio',
        shows: ({ check, state }) => check.check === 'receipt-count' && state.receipts === 1,
      },
    ],
  ],
  [
    /parcelas/i,
    [
      {
        // Equal values look the same in any order.
        name: 'parcelas de valores diferentes, em que a ordem aparece',
        shows: ({ check }) => check.check === 'installments' && new Set(check.expected).size > 1,
      },
    ],
  ],
  [
    /período|\bdatas?\b/i,
    [
      {
        name: 'uma venda na data inicial do período',
        shows: ({ check, state }) =>
          check.check === 'in-period' && check.expected && check.from === state.date,
      },
      {
        name: 'uma venda na data final do período',
        shows: ({ check, state }) =>
          check.check === 'in-period' && check.expected && check.to === state.date,
      },
    ],
  ],
  [
    /admite.*estorno/i,
    [refundAfter(2, 'uma única solicitação depois de repetir o cancelamento'), wholeRefund],
  ],
  [/estorno/i, [refundAfter(1, 'uma única solicitação depois de um cancelamento'), wholeRefund]],
  [
    /ramal/i,
    [
      {
        name: 'um telefone com ramal na observação salva',
        shows: ({ check }) =>
          check.check === 'note' && /\d{4}.*(ramal|\br\.?|\bx)\s*\d/i.test(check.expected),
      },
    ],
  ],
  [
    /observação|salvo/i,
    [{ name: 'o texto salvo na observação', shows: ({ check }) => check.check === 'note' }],
  ],
]

const unknownRule: Condition = {
  name: 'uma verificação reconhecida para esta regra',
  shows: () => false,
}

/**
 * Conditions of a rule or criterion that no case showed. Empty means that the cases exercised what
 * the sentence says, which is not a proof for every possible value.
 */
export function missingFor(programs: readonly CaseProgram[], sentence: string): string[] {
  const shown = programs.flatMap(({ steps, checks }) =>
    checks
      .filter((check) => referenceOf(steps, check)(check.expected) === true)
      .map((check) => ({ check, state: requiredOf(steps, check.sale) })),
  )
  const conditions = demands.find(([pattern]) => pattern.test(sentence))?.[1] ?? [unknownRule]
  return conditions.filter(({ shows }) => !shown.some(shows)).map(({ name }) => name)
}
