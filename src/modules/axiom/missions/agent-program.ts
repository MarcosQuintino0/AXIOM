/*
 * The closed language in which an agent describes a case. The engine validates it, runs each
 * action in the synthetic laboratory and reads every observed value back from the records.
 */
import type { CaseProgram, CountCheck, ProgramCheck, ProgramStep } from './agent-model.js'
import {
  type Fields,
  fieldsOf,
  flagOf,
  integerOf,
  InvalidAnswer,
  listOf,
  textOf,
  wordOf,
} from './agent-reader.js'
import {
  type CheckReading,
  type CheckValue,
  folded,
  referenceOf,
  supportOf,
} from './agent-reference.js'
import type { CaseSpec, CaseTools, Evidence, LabReader, Sale, Scenario } from './model.js'
import { money } from './money.js'

const MAX_CENTS = 10_000_000
const MAX_COUNT = 1000

const actions = ['create-sale', 'cancel-sale', 'edit-note', 'send-receipt'] as const
const counts = ['refund-count', 'refund-total', 'credit-count', 'balance', 'receipt-count'] as const
const checks = [
  ...counts,
  'sale-state',
  'note',
  'installments',
  'history-contains',
  'found-by-search',
  'in-period',
] as const
const isCount = (kind: (typeof checks)[number]): kind is CountCheck =>
  counts.some((entry) => entry === kind)

/** Name of a sale inside one case. It is only a key in memory and never reaches the laboratory. */
function aliasOf(value: unknown, path: string): string {
  const alias = textOf(value, path, 16)
  if (!/^[a-z][a-z0-9]*$/i.test(alias))
    throw new InvalidAnswer(
      `${path} precisa ter de 1 a 16 letras sem acento ou números e começar com letra, como venda1 ou ultimoDia.`,
    )
  return alias
}

function dateOf(value: unknown, path: string): string {
  const date = textOf(value, path, 10)
  const parsed = new Date(`${date}T00:00:00.000Z`)
  const real = !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
  if (!real) throw new InvalidAnswer(`${path} precisa ser uma data real no formato AAAA-MM-DD.`)
  return date
}

function readStep(value: unknown, path: string): ProgramStep {
  const open = ['action', 'sale', 'cents', 'installments', 'date', 'simultaneous', 'note']
  const action = wordOf(fieldsOf(value, path, open).action, `${path}.action`, actions)
  const own = {
    'create-sale': ['cents', 'installments', 'date'],
    'cancel-sale': ['simultaneous'],
    'edit-note': ['note'],
    'send-receipt': [],
  }[action]
  const step = fieldsOf(value, path, ['action', 'sale', ...own])
  const sale = aliasOf(step.sale, `${path}.sale`)
  if (action === 'create-sale')
    return {
      action,
      sale,
      cents: integerOf(step.cents, `${path}.cents`, 1, MAX_CENTS),
      installments: integerOf(step.installments, `${path}.installments`, 1, 24),
      date: dateOf(step.date, `${path}.date`),
    }
  if (action === 'cancel-sale')
    return {
      action,
      sale,
      simultaneous: integerOf(step.simultaneous, `${path}.simultaneous`, 1, 3),
    }
  if (action === 'edit-note') return { action, sale, note: textOf(step.note, `${path}.note`, 200) }
  return { action, sale }
}

function readFlagCheck(
  check: 'history-contains' | 'found-by-search' | 'in-period',
  fields: Fields,
  path: string,
  sale: string,
): ProgramCheck {
  const expected = flagOf(fields.expected, `${path}.expected`)
  if (check !== 'in-period')
    return { check, sale, text: textOf(fields.text, `${path}.text`, 200), expected }
  const from = dateOf(fields.from, `${path}.from`)
  const to = dateOf(fields.to, `${path}.to`)
  return { check, sale, from, to, expected }
}

function readCheck(value: unknown, path: string): ProgramCheck {
  const open = ['check', 'sale', 'expected', 'text', 'from', 'to']
  const check = wordOf(fieldsOf(value, path, open).check, `${path}.check`, checks)
  const extra: Partial<Record<typeof check, string[]>> = {
    'history-contains': ['text'],
    'found-by-search': ['text'],
    'in-period': ['from', 'to'],
  }
  const fields = fieldsOf(value, path, ['check', 'sale', 'expected', ...(extra[check] ?? [])])
  const sale = aliasOf(fields.sale, `${path}.sale`)
  const at = `${path}.expected`
  if (isCount(check)) {
    const inCents = check === 'refund-total' || check === 'balance'
    const max = inCents ? MAX_CENTS * 10 : MAX_COUNT
    const min = check === 'balance' ? -max : 0
    return { check, sale, expected: integerOf(fields.expected, at, min, max) }
  }
  if (check === 'sale-state')
    return { check, sale, expected: wordOf(fields.expected, at, ['paid', 'cancelled']) }
  if (check === 'note') return { check, sale, expected: textOf(fields.expected, at, 200) }
  if (check === 'installments') {
    const cents = (entry: unknown, where: string) => integerOf(entry, where, 0, MAX_CENTS)
    return { check, sale, expected: listOf(fields.expected, at, [1, 24], cents) }
  }
  return readFlagCheck(check, fields, path, sale)
}

/** Every sale is created once, before anything uses it. */
function checkSales({ steps, checks: asked }: CaseProgram, path: string): void {
  const known = new Set<string>()
  for (const [index, step] of steps.entries()) {
    const creates = step.action === 'create-sale'
    if (creates && known.has(step.sale))
      throw new InvalidAnswer(`${path}.steps[${index}] cria de novo a venda ${step.sale}.`)
    if (!creates && !known.has(step.sale))
      throw new InvalidAnswer(`${path}.steps[${index}] usa uma venda que ainda não foi criada.`)
    known.add(step.sale)
  }
  const lost = asked.findIndex((entry) => !known.has(entry.sale))
  if (lost >= 0) throw new InvalidAnswer(`${path}.checks[${lost}] usa uma venda que não existe.`)
}

/** Validate the steps and checks of a case. Anything outside of the closed list is refused. */
export function readProgram(value: unknown, path: string): CaseProgram {
  const fields = fieldsOf(value, path, ['steps', 'checks'])
  const program = {
    steps: listOf(fields.steps, `${path}.steps`, [1, 12], readStep),
    checks: listOf(fields.checks, `${path}.checks`, [1, 8], readCheck),
  }
  checkSales(program, path)
  return program
}

/* ----------------------------------------------------------------- execution */

const total = (items: { cents: number }[]) => items.reduce((sum, item) => sum + item.cents, 0)
const yes = (value: boolean) => (value ? 'sim' : 'não')
const states = { paid: 'paga', cancelled: 'cancelada' }

const labels: Readonly<Record<CountCheck, string>> = {
  'refund-count': 'solicitações de estorno',
  'refund-total': 'valor total solicitado em estornos',
  'credit-count': 'créditos no saldo',
  balance: 'saldo',
  'receipt-count': 'comprovantes registrados',
}

function countOf(lab: LabReader, sale: Sale, check: CountCheck): number {
  if (check === 'refund-count') return lab.refunds(sale.payment).length
  if (check === 'refund-total') return total(lab.refunds(sale.payment))
  if (check === 'receipt-count') return lab.receipts(sale.id).length
  const movements = lab.movements(sale.id)
  if (check === 'balance') return total(movements)
  return movements.filter((movement) => movement.cents < 0).length
}

type FlagCheck = Extract<ProgramCheck, { expected: boolean }>

function flagReading(lab: LabReader, sale: Sale, check: FlagCheck): [string, boolean] {
  if (check.check === 'in-period') {
    const listed = lab.salesBetween(check.from, check.to)
    const label = `aparece no período de ${check.from} a ${check.to}`
    return [label, listed.some((item) => item.id === sale.id)]
  }
  if (check.check === 'found-by-search') {
    const listed = lab.search(check.text)
    return [`encontrada pela busca "${check.text}"`, listed.some((item) => item.id === sale.id)]
  }
  // The agent does not know the exact words of the product, so letter case is ignored here.
  const wanted = folded(check.text)
  const found = lab.history(sale.id).some((line) => folded(line.text).includes(wanted))
  return [`histórico contém "${check.text}"`, found]
}

const isFlag = (check: ProgramCheck): check is FlagCheck => typeof check.expected === 'boolean'

/** Name of a check and its value in the records. The observed value never comes from the agent. */
function observe(lab: LabReader, sale: Sale, check: ProgramCheck): [string, CheckValue] {
  if (isFlag(check)) return flagReading(lab, sale, check)
  if (check.check === 'sale-state') return ['situação', sale.state]
  if (check.check === 'note') return ['observação', sale.note]
  if (check.check === 'installments')
    return ['parcelas em ordem', sale.installments.map((item) => item.cents)]
  return [labels[check.check], countOf(lab, sale, check.check)]
}

/** Write a value of a check for the person. */
function show(check: ProgramCheck['check'], value: CheckValue): string {
  if (typeof value === 'boolean') return yes(value)
  if (Array.isArray(value)) return value.map(money).join(', ')
  if (typeof value === 'number')
    return check === 'refund-total' || check === 'balance' ? money(value) : String(value)
  if (check === 'sale-state') return value === 'paid' ? states.paid : states.cancelled
  return `"${value}"`
}

function saleOf(tools: CaseTools, ids: ReadonlyMap<string, string>, alias: string): Sale {
  const sale = tools.lab.sale(ids.get(alias) ?? '')
  if (!sale) throw new Error('Sale not found')
  return sale
}

async function perform(tools: CaseTools, steps: ProgramStep[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>()
  for (const [index, step] of steps.entries()) {
    const name = `passo-${index + 1}`
    if (step.action === 'create-sale') {
      const { cents, installments, date } = step
      const [receipt] = await tools.act(name, [{ kind: 'create-sale', cents, installments, date }])
      ids.set(step.sale, receipt?.sale ?? '')
      continue
    }
    const sale = saleOf(tools, ids, step.sale).id
    if (step.action === 'cancel-sale') {
      const cancel = { kind: 'cancel-sale', sale } as const
      await tools.act(
        name,
        Array.from({ length: step.simultaneous }, () => cancel),
      )
    } else if (step.action === 'edit-note')
      await tools.act(name, [{ kind: 'edit-note', sale, note: step.note }])
    else await tools.act(name, [{ kind: 'send-receipt', sale }])
  }
  return ids
}

/** Records of one sale, from the three places that keep them. */
function timelineOf(lab: LabReader, sale: Sale): Evidence['timeline'] {
  return [
    ...lab.history(sale.id).map((line) => ({
      time: line.time,
      source: 'Histórico',
      text: `${sale.id}: ${line.text}`,
    })),
    ...lab.refunds(sale.payment).map((refund) => ({
      time: refund.time,
      source: 'Gateway local',
      text: `${sale.id}: ${refund.id} aceito, ${money(refund.cents)}.`,
    })),
    ...lab.movements(sale.id).map((movement) => ({
      time: movement.time,
      source: 'Saldo',
      text: `${sale.id}: lançamento ${movement.id} de ${money(movement.cents)}.`,
    })),
  ]
}

async function runProgram(tools: CaseTools, program: CaseProgram): Promise<Evidence> {
  const ids = await perform(tools, program.steps)
  const sales = [...ids.keys()].map((alias) => saleOf(tools, ids, alias))
  const readings = program.checks.map((check): CheckReading => {
    const sale = saleOf(tools, ids, check.sale)
    const [label, observed] = observe(tools.lab, sale, check)
    const allowed = referenceOf(program.steps, check, sale.id)
    return {
      label: `${sale.id}, ${label}`,
      expected: show(check.check, check.expected),
      observed: show(check.check, observed),
      expectedAllowed: allowed(check.expected),
      observedAllowed: allowed(observed),
    }
  })
  const lines = (side: 'expected' | 'observed') =>
    readings.map((reading) => `${reading.label}: ${reading[side]}`).join('; ')
  return {
    subject: `${sales.length > 1 ? 'Vendas' : 'Venda'} ${sales.map((sale) => sale.id).join(', ')}`,
    expected: lines('expected'),
    observed: lines('observed'),
    matches: readings.every((reading) => reading.expected === reading.observed),
    timeline: sales
      .flatMap((sale) => timelineOf(tools.lab, sale))
      .sort((left, right) => left.time.localeCompare(right.time)),
    ...supportOf(readings),
  }
}

/** Turn a validated program into a scenario that the engine can run and repeat. */
export const programScenario = (spec: CaseSpec, program: CaseProgram): Scenario => ({
  spec,
  run: (tools) => runProgram(tools, program),
})

/* -------------------------------------------------------------------- schema */

const text = { type: 'string' }
const whole = { type: 'integer' }
const flag = { type: 'boolean' }
const option = (name: 'action' | 'check', value: string, fields: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: [name, 'sale', ...Object.keys(fields)],
  properties: { [name]: { type: 'string', enum: [value] }, sale: text, ...fields },
})

/** JSON Schema of the steps and checks, the same closed list that `readProgram` accepts. */
export const programSchema = {
  steps: {
    type: 'array',
    minItems: 1,
    maxItems: 12,
    items: {
      anyOf: [
        option('action', 'create-sale', { cents: whole, installments: whole, date: text }),
        option('action', 'cancel-sale', { simultaneous: whole }),
        option('action', 'edit-note', { note: text }),
        option('action', 'send-receipt', {}),
      ],
    },
  },
  checks: {
    type: 'array',
    minItems: 1,
    maxItems: 8,
    items: {
      anyOf: [
        ...counts.map((check) => option('check', check, { expected: whole })),
        option('check', 'sale-state', {
          expected: { type: 'string', enum: ['paid', 'cancelled'] },
        }),
        option('check', 'note', { expected: text }),
        option('check', 'installments', { expected: { type: 'array', items: whole } }),
        option('check', 'history-contains', { text, expected: flag }),
        option('check', 'found-by-search', { text, expected: flag }),
        option('check', 'in-period', { from: text, to: text, expected: flag }),
      ],
    },
  },
}
