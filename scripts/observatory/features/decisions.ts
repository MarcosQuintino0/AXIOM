export const reviewSkill = 'qa-revisar'
export const reportSkill = 'qa-reportar'
export const investigationSkill = 'qa-investigar'

export const outcomes = [
  {
    id: 'confirmado',
    title: 'Confirmado',
    color: '#61dfbc',
    heading: 'A taxa apareceu duas vezes',
    input: 'O pedido reaberto soma R$ 30 para dois itens de R$ 10 e uma taxa de R$ 5.',
    rule: 'O critério AC-4 permite uma única taxa por pedido. O total esperado é R$ 25.',
    evidence:
      'Um item totalizou R$ 15. Com dois itens, o total ficou R$ 5 acima do esperado mesmo após reabrir o pedido.',
    choice:
      'Pedir revisão independente. Em ambiente restaurado, outra pessoa reproduziu a diferença e usou um novo controle. Um item de R$ 20 resultou em R$ 25.',
    output:
      'O último parecer confirmou a divergência. Guarde a regra e a reprodução no chamado local. A causa ainda precisa ser investigada.',
    target: reportSkill,
    action: 'Preparar o chamado',
  },
  {
    id: 'inconclusivo',
    title: 'Inconclusivo',
    color: '#ffbe79',
    heading: 'O cupom sumiu após o estorno',
    input: 'O recibo deixou de mostrar um cupom depois do estorno.',
    rule: 'O critério AC-1 pede para ocultar cupons estornados. O manual da mesma versão exige o histórico completo.',
    evidence:
      'No ambiente restaurado, o controle independente mostrou que só os cupons estornados sumiram.',
    choice:
      'Interromper a confirmação. Repetir a ação demonstra o efeito, mas as fontes ainda divergem sobre o resultado esperado.',
    output:
      'Registrar parecer inconclusivo, sem abrir chamado. Perguntar ao responsável pela regra se o histórico deve incluir cupons estornados.',
    target: investigationSkill,
    action: 'Voltar à investigação',
  },
]
