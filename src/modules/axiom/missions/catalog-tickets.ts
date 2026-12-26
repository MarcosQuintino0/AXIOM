import type { BaseName, TicketSpec } from './model.js'

type Text = Pick<TicketSpec, 'title' | 'summary' | 'description' | 'area' | 'criteria'>

const texts: (Text & { number: string })[] = [
  {
    number: '4521',
    title: 'Cancelamento sem estorno',
    summary: 'O pedido é cancelado, mas o valor pago no cartão não é devolvido.',
    description:
      'Ao cancelar, solicitar o estorno uma única vez, ajustar o saldo e registrar a operação.',
    area: 'Financeiro',
    criteria: [
      'Cancelar uma venda paga solicita o estorno integral uma única vez.',
      'O saldo da venda volta a zero depois do estorno.',
      'O histórico registra o cancelamento e a solicitação de estorno.',
    ],
  },
  {
    number: '4522',
    title: 'Filtro por data',
    summary: 'O filtro por período pode deixar vendas de fora.',
    description: 'O período escolhido deve incluir o primeiro e o último dia.',
    area: 'Relatórios',
    criteria: ['As vendas das datas inicial e final aparecem no resultado.'],
  },
  {
    number: '4523',
    title: 'Total do extrato',
    summary: 'O total do extrato não bate depois de um cancelamento.',
    description: 'O extrato deve somar o pagamento e o crédito do estorno.',
    area: 'Financeiro',
    criteria: ['Uma venda cancelada soma zero no extrato.'],
  },
  {
    number: '4524',
    title: 'Mensagem de devolução',
    summary: 'O cliente não sabe qual valor será devolvido.',
    description: 'Depois do cancelamento, informar a solicitação de estorno e o valor.',
    area: 'Atendimento',
    criteria: ['O histórico informa a solicitação de estorno com o valor.'],
  },
  {
    number: '4525',
    title: 'Saldo após edição',
    summary: 'Há receio de que editar a venda mude o saldo.',
    description: 'Alterar a observação não pode mudar valores.',
    area: 'Financeiro',
    criteria: ['O saldo da venda é o mesmo antes e depois da edição.'],
  },
  {
    number: '4526',
    title: 'Cadastro de telefone',
    summary: 'O ramal informado no telefone pode se perder.',
    description: 'O atendente anota o telefone com ramal na observação da venda.',
    area: 'Cadastro',
    criteria: ['O telefone com ramal continua legível depois de salvo.'],
  },
  {
    number: '4527',
    title: 'Busca de pedidos',
    summary: 'A busca não encontra pedidos quando as letras são diferentes.',
    description: 'Buscar pela observação deve ignorar maiúsculas e minúsculas.',
    area: 'Pedidos',
    criteria: ['A busca encontra o pedido escrito com maiúsculas ou minúsculas.'],
  },
  {
    number: '4528',
    title: 'Envio do comprovante',
    summary: 'O comprovante precisa ser enviado uma vez.',
    description: 'Ao pedir o envio, registrar um comprovante para a venda.',
    area: 'Atendimento',
    criteria: ['Um pedido de envio gera um comprovante.'],
  },
  {
    number: '4529',
    title: 'Ordem das parcelas',
    summary: 'As parcelas podem aparecer fora de ordem.',
    description: 'Listar as parcelas em ordem e somar o valor total da venda.',
    area: 'Financeiro',
    criteria: ['As parcelas aparecem em ordem e somam o valor da venda.'],
  },
  {
    number: '4530',
    title: 'Campo de observação',
    summary: 'Acentos na observação podem ser perdidos.',
    description: 'A observação salva deve ser igual ao texto digitado.',
    area: 'Pedidos',
    criteria: ['O texto salvo é igual ao texto digitado.'],
  },
]

/** The ten fictional tickets. Bases alternate, so two missions can write at the same time. */
export const tickets: readonly TicketSpec[] = texts.map((text, index) => {
  const base: BaseName = index % 2 === 0 ? 'A' : 'B'
  return {
    ...text,
    kind: 'Correção de defeito',
    priority: text.number === '4521' ? 'high' : 'normal',
    base,
    version: '4.18.2',
  }
})
