/* Scenarios of ticket 4521, the cancellation of a paid sale. */
import type { CaseTools, Evidence, Refund, Sale } from './model.js'
import { money } from './money.js'
import {
  cancelOnce,
  type CaseDefinition,
  compare,
  paidSale,
  spec,
  timelineOf,
} from './scenarios.js'

const day = 24 * 60 * 60 * 1000
const listed = new Intl.ListFormat('pt-BR')

const creditsOf = (tools: CaseTools, sale: Sale) =>
  tools.lab.movements(sale.id).filter((movement) => movement.cents < 0)
const sum = (values: { cents: number }[]) => values.reduce((total, item) => total + item.cents, 0)
/** Values requested, exactly as read. */
const requestedValues = (refunds: Refund[]) => refunds.map((refund) => refund.cents)
/** Values credited, as positive numbers. */
const creditedValues = (tools: CaseTools, sale: Sale) =>
  creditsOf(tools, sale).map((credit) => -credit.cents)

/** One value when all are equal. Otherwise every value, so that no difference is hidden. */
const amounts = (values: number[]) =>
  listed.format((new Set(values).size === 1 ? values.slice(0, 1) : values).map(money))
function requests(values: number[]) {
  if (values.length === 0) return 'Nenhuma solicitação'
  const noun = values.length === 1 ? 'solicitação' : 'solicitações'
  return `${values.length} ${noun} de ${amounts(values)}`
}
function withCredits(values: number[]) {
  if (values.length === 0) return 'sem crédito'
  return `com ${values.length} ${values.length === 1 ? 'crédito' : 'créditos'} de ${amounts(values)}`
}
function creditText(values: number[]) {
  if (values.length === 0) return 'Nenhum crédito.'
  if (values.length === 1) return `Um crédito de ${amounts(values)}.`
  return `${values.length} créditos de ${amounts(values)}.`
}
const balanceText = (balance: number, credits: number[]) =>
  `Saldo ${money(balance)}, ${withCredits(credits)}`

async function cancelled(tools: CaseTools): Promise<Sale> {
  const sale = await paidSale(tools)
  await cancelOnce(tools, sale)
  return sale
}

async function fullRefund(tools: CaseTools): Promise<Evidence> {
  const sale = await cancelled(tools)
  const observed = requests(requestedValues(tools.lab.refunds(sale.payment)))
  return compare(tools, sale, requests([sale.cents]), observed)
}

async function balanceAfter(tools: CaseTools): Promise<Evidence> {
  const sale = await cancelled(tools)
  const balance = sum(tools.lab.movements(sale.id))
  const observed = balanceText(balance, creditedValues(tools, sale))
  return compare(tools, sale, balanceText(0, [sale.cents]), observed)
}

async function paymentHistory(tools: CaseTools): Promise<Evidence> {
  const sale = await cancelled(tools)
  const lines = tools.lab.history(sale.id).map((line) => line.text)
  const refund = tools.lab.refunds(sale.payment)[0]?.id ?? 'sem número'
  const found = [
    lines.some((line) => line.startsWith('Cancelamento')) ? 'cancelamento' : '',
    lines.some((line) => line.includes(`estorno ${refund}`)) ? `estorno ${refund}` : '',
  ].filter(Boolean)
  const expected = `Histórico com cancelamento e estorno ${refund}`
  return compare(tools, sale, expected, `Histórico com ${found.join(' e ') || 'nada'}`)
}

async function reconciliation(tools: CaseTools): Promise<Evidence> {
  const sale = await cancelled(tools)
  const movements = tools.lab.movements(sale.id).filter((item) => item.payment === sale.payment)
  const paid = sum(movements.filter((item) => item.cents > 0))
  const returned = -sum(movements.filter((item) => item.cents < 0))
  const text = (entry: number, exit: number) => `Entrada ${money(entry)} e saída ${money(exit)}`
  return compare(tools, sale, text(sale.cents, sale.cents), text(paid, returned))
}

const onTime = 'Crédito registrado dentro de 24 horas'

/** Say what the two recorded times show. A time that cannot be read supports no conclusion. */
function creditTiming(
  asked: string | undefined,
  credited: string | undefined,
): Pick<Evidence, 'observed' | 'inconclusive'> {
  if (credited === undefined) return { observed: 'Nenhum crédito registrado' }
  if (asked === undefined) return { observed: 'Crédito registrado sem solicitação de estorno' }
  const elapsed = Date.parse(credited) - Date.parse(asked)
  if (Number.isNaN(elapsed))
    return {
      observed: 'Horário da solicitação ou do crédito ilegível',
      inconclusive: 'O laboratório não informou horários válidos para calcular o prazo.',
    }
  const times = `solicitação em ${asked} e crédito em ${credited}`
  if (elapsed < 0) return { observed: `Crédito registrado antes da solicitação: ${times}` }
  if (elapsed > day) return { observed: `Crédito registrado depois de 24 horas: ${times}` }
  return { observed: onTime }
}

async function deadline(tools: CaseTools): Promise<Evidence> {
  const sale = await cancelled(tools)
  const asked = tools.lab.refunds(sale.payment)[0]?.time
  const timing = creditTiming(asked, creditsOf(tools, sale)[0]?.time)
  return {
    ...compare(tools, sale, onTime, timing.observed),
    ...timing,
    caution: 'Confere o crédito no simulador. Não confere o cartão do cliente.',
  }
}

function concurrentTimeline(tools: CaseTools, sale: Sale, refunds: Refund[]) {
  const credits = creditsOf(tools, sale)
  const ids = listed.format(refunds.map((refund) => refund.id))
  const accepted = ids ? `aceitou ${ids}` : 'não aceitou solicitação'
  const doubt = refunds.length > 1 && credits.length === 1 ? ' Não há prova de dois créditos.' : ''
  return [
    {
      time: timelineOf(tools, sale)[1]?.time ?? '',
      source: 'API',
      text: `Dois cancelamentos simultâneos para a venda ${sale.id}.`,
    },
    {
      time: refunds[0]?.time ?? '',
      source: 'Gateway local',
      text: `O simulador ${accepted} para o pagamento ${sale.payment}.`,
    },
    {
      time: credits[0]?.time ?? '',
      source: 'Saldo',
      text: creditText(creditedValues(tools, sale)) + doubt,
    },
  ]
}

async function concurrent(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools)
  const cancel = { kind: 'cancel-sale', sale: sale.id } as const
  await tools.act('cancelar', [cancel, cancel])
  const refunds = tools.lab.refunds(sale.payment)
  const credits = creditedValues(tools, sale)
  const requested = requests(requestedValues(refunds))
  // The credit appears in the result only when it is not the single full credit of the sale.
  const fullCredit = credits.length === 1 && credits[0] === sale.cents
  const observed = fullCredit ? requested : `${requested}, ${withCredits(credits)}`
  return {
    ...compare(tools, sale, requests([sale.cents]), observed),
    timeline: concurrentTimeline(tools, sale, refunds),
    caution:
      credits.length === 1
        ? 'O saldo registrou um único crédito. Não há prova de crédito em dobro.'
        : `Registro do saldo: ${creditText(credits)}`,
  }
}

/** Scenarios of ticket 4521, in the order of plan 1 followed by the hazard scenario. */
export const refundCases: readonly CaseDefinition[] = [
  {
    spec: {
      ...spec('CT-01', 'Estorno integral de R$ 150', 'FIN-018', 'Aceite do chamado'),
      priority: 'critical',
    },
    run: fullRefund,
  },
  {
    spec: {
      ...spec('CT-02', 'Saldo após cancelamento', 'FIN-024', 'Regra FIN-024'),
      priority: 'critical',
    },
    run: balanceAfter,
  },
  {
    spec: spec('CT-03', 'Histórico do pagamento', 'FIN-031', 'Regra FIN-031'),
    run: paymentHistory,
  },
  {
    spec: spec('CT-04', 'Conciliação do saldo', 'FIN-024', 'Impacto indireto'),
    run: reconciliation,
  },
  {
    spec: {
      ...spec('CT-05', 'Prazo do estorno', 'FIN-047', 'Fontes divergentes'),
      question: 'prazo',
    },
    run: deadline,
  },
  {
    spec: {
      ...spec('CT-06', 'Cancelamento simultâneo', 'FIN-018', 'Tentativa automática'),
      priority: 'critical',
    },
    hazard: 'retry',
    run: concurrent,
  },
]
