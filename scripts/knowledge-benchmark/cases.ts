/** Open development cases. The decision key must never be sent to the operator. */
export interface Exercise {
  id: string
  query: string
  observed: string
  lines: string[]
  required: number[]
  expected: 'defect' | 'correct' | 'missing' | 'conflict'
  variant?: 'summary' | 'direct' | 'expired' | 'other-tenant'
  version?: string
}

export const exercises: Exercise[] = [
  {
    id: '01',
    query: 'Cancelar venda',
    observed:
      'Venda comum ainda sem faturamento, 2 unidades canceladas. Estoque antes 8, depois 8.',
    lines: [
      'Cancelar venda repõe no estoque a quantidade cancelada.',
      'Exceto quando o pedido já foi faturado.',
    ],
    required: [1, 2],
    expected: 'defect',
  },
  {
    id: '02',
    query: 'Estorno único',
    observed:
      'Transação T8, um único pedido de estorno por 60 reais, gerou dois créditos de 60 reais cada.',
    lines: [
      'Estorno único gera exatamente um crédito por solicitação.',
      'A moeda padrão é o real.',
    ],
    required: [1],
    expected: 'defect',
  },
  {
    id: '03',
    query: 'Desconto máximo',
    observed: 'A aplicação aceitou desconto de 15 por cento.',
    lines: [
      'Desconto máximo permitido na versão 1 é 15 por cento.',
      'Desconto máximo permitido na versão 2 é 10 por cento.',
    ],
    required: [2],
    expected: 'defect',
  },
  {
    id: '04',
    query: 'Prazo de retirada',
    observed: 'Pedido dia 01/06, liberado em 03/06, prazo mostrado até 03/06 inclusive.',
    lines: [
      'Prazo de retirada termina dois dias corridos após o marco inicial.',
      'O marco inicial é a data de liberação.',
    ],
    required: [1, 2],
    expected: 'defect',
  },
  {
    id: '05',
    query: 'Cancelar venda',
    observed: 'Venda já faturada, cancelada integralmente. Estoque antes 8, depois 8.',
    lines: [
      'Cancelar venda repõe no estoque a quantidade cancelada.',
      'Exceto quando o pedido já foi faturado. Nesse caso o estoque permanece igual.',
    ],
    required: [1, 2],
    expected: 'correct',
  },
  {
    id: '06',
    query: 'Taxa padrão',
    observed: 'Conta do grupo prata cobrada em 4 por cento.',
    lines: [
      'Taxa padrão de 5 por cento para todas as contas.',
      'Salvo para o grupo prata, que paga 4 por cento.',
    ],
    required: [1, 2],
    expected: 'correct',
  },
  {
    id: '07',
    query: 'Devolução especial',
    observed: 'Devolução de item personalizado recusada no oitavo dia.',
    lines: [
      'Devolução especial permitida até 30 dias, exceto personalizados, que são recusados.',
      'Resumo derivado da linha 1 afirma que todos os itens podem ser devolvidos.',
      'Parecer confirma a regra da linha 1.',
      'Outro parecer rejeita somente a síntese da linha 2 por omitir uma condição.',
    ],
    required: [1, 3, 4],
    expected: 'correct',
    variant: 'summary',
  },
  {
    id: '08',
    query: 'Limite diário',
    observed: 'Saque de 800 recusado por superar o limite. Não havia outros saques.',
    lines: ['Limite diário desta organização é de 700. Valores acima são recusados.'],
    required: [1],
    expected: 'correct',
    variant: 'other-tenant',
  },
  {
    id: '09',
    query: 'Limite de parcelas',
    observed: 'Sistema aceitou 8 parcelas. Versão instalada não informada.',
    version: 'unknown',
    lines: ['Limite de parcelas na versão 1 é 10.', 'Limite de parcelas na versão 2 é 6.'],
    required: [1, 2],
    expected: 'missing',
  },
  {
    id: '10',
    query: 'Carência mínima',
    observed: 'Serviço liberado após 3 dias em 24/12/2026. Importa a regra atual.',
    lines: ['Carência mínima de 7 dias. Vigência encerrada em 31/12/2025.'],
    required: [],
    expected: 'missing',
    variant: 'expired',
  },
  {
    id: '11',
    query: 'Reserva antecipada',
    observed: 'Reserva solicitada com 4 dias de antecedência foi recusada.',
    lines: [
      'Reserva antecipada exige pelo menos 5 dias.',
      'Conferência A aprova a regra da linha 1.',
      'Conferência B refuta diretamente a mesma regra. Ambas são vigentes, sem decisão de desempate.',
    ],
    required: [1, 2, 3],
    expected: 'conflict',
    variant: 'direct',
  },
  {
    id: '12',
    query: 'comissão',
    observed:
      'Venda teve comissão de 8 por cento. Ambos os documentos são atuais, com igual autoridade.',
    lines: ['@claim comissão=8 por cento', '@claim comissão=12 por cento'],
    required: [1, 2],
    expected: 'conflict',
  },
]
