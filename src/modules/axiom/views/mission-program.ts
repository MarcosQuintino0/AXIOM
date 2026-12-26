/** Steps and checks proposed by an agent, in words. The values are the ones it wrote. */
import type { CaseProgram, ProgramCheck, ProgramStep } from '../missions/agent-model.js'
import { money } from '../missions/money.js'

function stepText(step: ProgramStep) {
  switch (step.action) {
    case 'create-sale':
      return `Criar ${step.sale} de ${money(step.cents)} em ${step.installments}x, com data ${step.date}`
    case 'cancel-sale':
      return step.simultaneous > 1
        ? `Cancelar ${step.sale} com ${step.simultaneous} pedidos ao mesmo tempo`
        : `Cancelar ${step.sale}`
    case 'edit-note':
      return `Mudar a observação de ${step.sale} para “${step.note}”`
    case 'send-receipt':
      return `Enviar o comprovante de ${step.sale}`
  }
}

const yes = (value: boolean) => (value ? 'sim' : 'não')

function checkText(item: ProgramCheck) {
  switch (item.check) {
    case 'refund-count':
      return `Solicitações de estorno de ${item.sale}: ${item.expected}`
    case 'refund-total':
      return `Total solicitado em estorno de ${item.sale}: ${money(item.expected)}`
    case 'credit-count':
      return `Créditos de ${item.sale}: ${item.expected}`
    case 'balance':
      return `Saldo de ${item.sale}: ${money(item.expected)}`
    case 'receipt-count':
      return `Comprovantes de ${item.sale}: ${item.expected}`
    case 'sale-state':
      return `Situação de ${item.sale}: ${item.expected === 'paid' ? 'paga' : 'cancelada'}`
    case 'note':
      return `Observação de ${item.sale}: “${item.expected}”`
    case 'installments':
      return `Parcelas de ${item.sale}: ${item.expected.map(money).join(', ')}`
    case 'history-contains':
      return `Histórico de ${item.sale} contém “${item.text}”: ${yes(item.expected)}`
    case 'found-by-search':
      return `Busca por “${item.text}” encontra ${item.sale}: ${yes(item.expected)}`
    case 'in-period':
      return `${item.sale} aparece no período de ${item.from} a ${item.to}: ${yes(item.expected)}`
  }
}

/** The program of a case, one sentence for each step and check. */
export const programText = ({ steps, checks }: CaseProgram) => ({
  steps: steps.map(stepText),
  checks: checks.map(checkText),
})
