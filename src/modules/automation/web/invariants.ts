/** Closed catalogue of rules that hold in any system, each with the limit of its use. */
export const INVARIANTS: Record<string, { text: string; limit: string }> = {
  'INV-GRAVA': {
    text: 'O que a pessoa preencheu e a tela confirmou é o que se lê depois.',
    limit: 'Só para campos preenchidos pelo teste; não vale para valores que o sistema calcula.',
  },
  'INV-ERRO': {
    text: 'Falha do servidor nunca aparece como sucesso nem como lista vazia, e o digitado não some.',
    limit: 'Não define o texto da mensagem de erro.',
  },
  'INV-DESISTE': {
    text: 'Cancelar ou fechar sem confirmar não grava.',
    limit: 'Não vale para telas que anunciam salvamento automático.',
  },
  'INV-DUPLO': {
    text: 'Dois cliques seguidos em salvar criam um registro só.',
    limit: 'Só para a criação de um registro, não para ações que somam a cada clique.',
  },
  'INV-SOMA': {
    text: 'O total exibido é a soma das parcelas exibidas.',
    limit: 'Só quando a tela não mostra desconto, taxa ou outro ajuste.',
  },
  'INV-FILTRO': {
    text: 'A lista filtrada só traz itens que atendem ao filtro visível.',
    limit: 'Não define quais itens precisam aparecer nem a ordem.',
  },
}
