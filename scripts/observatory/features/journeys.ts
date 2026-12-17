import type { Journey } from './types.js'

/** Fictional walkthroughs. Each step names a real skill, never an automatic transition. */
export const journeys: Journey[] = [
  {
    id: 'bug',
    label: 'Do bug à regressão',
    title: 'O desconto continuou após remover um item',
    intro:
      'Pedidos abaixo de R$ 500 devem perder o desconto. O carrinho ficou em R$ 499,99 e ainda mostra o benefício.',
    steps: [
      {
        skill: 'qa-investigar',
        title: 'Reproduzir',
        text: 'Editar o pedido e registrar os totais antes e depois de reabri-lo.',
      },
      {
        skill: 'qa-revisar',
        title: 'Confirmar',
        text: 'Em ambiente restaurado, outro revisor confere a regra e testa com outro controle.',
      },
      {
        skill: 'qa-reportar',
        title: 'Relatar',
        text: 'Com parecer confirmado, guardar os passos e a evidência no chamado local.',
      },
      {
        skill: 'qa-retestar',
        title: 'Retestar',
        text: 'Após a correção, restaurar os dados e repetir a comparação que falhou.',
      },
      {
        skill: 'qa-automatizar',
        title: 'Automatizar',
        text: 'Com reteste aprovado, validar que o teste falha na versão anterior e passa na corrigida.',
      },
      {
        skill: 'qa-regressao',
        title: 'Proteger',
        text: 'Selecionar o teste validado para a próxima rodada de regressão de Pedidos.',
      },
    ],
    decision:
      'Se a revisão for inconclusiva, volte à investigação. Sem regra confirmada, mantenha o caso em aberto.',
    alternative: 'qa-investigar',
  },
  {
    id: 'mudanca',
    label: 'Da mudança ao teste',
    title: 'O cálculo do frete mudou',
    intro:
      'A equipe quer saber quais fluxos podem ter sido afetados e o que conferir antes da entrega.',
    steps: [
      {
        skill: 'qa-impacto',
        title: 'Mapear impacto',
        text: 'Localizar as telas e operações que usam o valor do frete.',
      },
      {
        skill: 'qa-planejar',
        title: 'Priorizar',
        text: 'Definir valores esperados para frete grátis, pago e retirada.',
      },
      {
        skill: 'qa-comparar',
        title: 'Comparar',
        text: 'Usar o mesmo endereço e a mesma massa nas duas versões locais.',
      },
      {
        skill: 'qa-regressao',
        title: 'Repetir testes',
        text: 'Com autorização, executar os casos validados de frete e os controles de totalização.',
      },
      {
        skill: 'qa-release-notes',
        title: 'Comunicar',
        text: 'Descrever apenas a mudança comprovada no rascunho das notas de versão.',
      },
    ],
    decision:
      'Se as versões divergirem sem explicação, investigue antes de classificar a mudança como intencional.',
    alternative: 'qa-investigar',
  },
  {
    id: 'lacuna',
    label: 'Da lacuna à evidência',
    title: 'Os testes conferem o total após a edição?',
    intro:
      'Há testes para criar pedidos. Falta saber se eles também conferem o total depois de remover um item.',
    steps: [
      {
        skill: 'qa-inteligencia',
        title: 'Localizar a lacuna',
        text: 'Abrir Pedidos no mapa de cobertura e procurar uma comparação revisada para a edição.',
      },
      {
        skill: 'qa-planejar',
        title: 'Definir a regra',
        text: 'Identificar a fonte dos valores esperados antes e depois de remover o item.',
      },
      {
        skill: 'qa-explorar',
        title: 'Variar condições',
        text: 'Variar a ordem de remoção e testar os dois lados do limite de desconto.',
      },
      {
        skill: 'qa-investigar',
        title: 'Checar o efeito',
        text: 'Conferir o total na tela e no pedido reaberto e registrar a comparação.',
      },
      {
        skill: 'qa-inteligencia',
        title: 'Rever a cobertura',
        text: 'Conferir se o teste automatizado compara o total e se o vínculo foi revisado.',
      },
    ],
    decision:
      'Se só houver evidência manual, mantenha a lacuna de automação e planeje o teste que falta.',
    alternative: 'qa-planejar',
  },
]
