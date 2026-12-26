/** Steps and checks proposed by an agent, in words. The values are the ones it wrote. */
import type { CaseProgram, ProgramCheck, ProgramStep } from '../missions/agent-model.js'
import { money } from '../missions/money.js'

/** How the page calls a sale that the program names, such as `a venda nº 104`. */
export type SaleNames = (alias: string) => string

const day = (date: string) => date.split('-').reverse().join('/')

function stepText(step: ProgramStep, nameOf: SaleNames) {
  const sale = nameOf(step.sale)
  switch (step.action) {
    case 'create-sale':
      return `Criar ${sale} de ${money(step.cents)} em ${step.installments}x, com data ${day(step.date)}`
    case 'cancel-sale':
      return step.simultaneous > 1
        ? `Cancelar ${sale} com ${step.simultaneous} pedidos ao mesmo tempo`
        : `Cancelar ${sale}`
    case 'edit-note':
      return `Mudar a observação para “${step.note}” em ${sale}`
    case 'send-receipt':
      return `Pedir o envio do comprovante para ${sale}`
  }
}

const yes = (value: boolean) => (value ? 'sim' : 'não')

/** Name of a check and the value that the rule asks for. */
export interface Planned {
  sale: string
  label: string
  expected: string
}

function plannedOf(item: ProgramCheck): [label: string, expected: string] {
  switch (item.check) {
    case 'refund-count':
      return ['Solicitações de estorno', String(item.expected)]
    case 'refund-total':
      return ['Valor total solicitado em estornos', money(item.expected)]
    case 'credit-count':
      return ['Créditos no saldo', String(item.expected)]
    case 'balance':
      return ['Saldo', money(item.expected)]
    case 'receipt-count':
      return ['Comprovantes registrados', String(item.expected)]
    case 'sale-state':
      return ['Situação', item.expected === 'paid' ? 'paga' : 'cancelada']
    case 'note':
      return ['Observação', `“${item.expected}”`]
    case 'installments':
      return ['Parcelas em ordem', item.expected.map(money).join(', ')]
    case 'history-contains':
      return [`Histórico contém “${item.text}”`, yes(item.expected)]
    case 'found-by-search':
      return [`Encontrada pela busca “${item.text}”`, yes(item.expected)]
    case 'in-period':
      return [`Aparece no período de ${day(item.from)} a ${day(item.to)}`, yes(item.expected)]
  }
}

/** The checks of a case before it runs. Afterwards the page shows what was recorded. */
export const plannedChecks = ({ checks }: CaseProgram): Planned[] =>
  checks.map((item) => {
    const [label, expected] = plannedOf(item)
    return { sale: item.sale, label, expected }
  })

/** One sentence for each step of a case. */
export const programSteps = ({ steps }: CaseProgram, nameOf: SaleNames) =>
  steps.map((step) => stepText(step, nameOf))
