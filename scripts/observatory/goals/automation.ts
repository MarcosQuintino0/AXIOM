import type { GoalAreaDefinition, GoalCount } from './types.js'

const criteria = { label: 'Critérios M01 a M12', path: 'docs/automacao-criterios.md' }
const apiBook = {
  label: 'Livro de métricas de API A01 a F07',
  path: 'docs/automacao-api-metricas.md',
}
const round21 = { label: 'Automação · rodada 21', path: 'evals/results/automacao-20261216-21.md' }
const round24 = { label: 'Automação · piloto 24', path: 'evals/results/automacao-20261216-24.md' }
const mutationDesign = {
  label: 'Protocolo do piloto de mutação',
  path: 'docs/engenharia/mutacao.md',
}
const mutationResult = { label: 'Resultado do piloto de mutação', path: 'evals/results/mutacao.md' }

function automationCount(
  numerator: number,
  denominator: number,
  unit: string,
  scope: string,
): GoalCount {
  return {
    numerator,
    denominator,
    unit,
    label: 'Rodada 21',
    date: '2026-12-16',
    scope,
    source: round21,
  }
}

function mutationCount(numerator: number, label: string): GoalCount {
  return {
    numerator,
    denominator: 126,
    unit: 'mutantes gerados',
    label,
    date: '2026-12-14',
    scope: 'StrykerJS em dois módulos internos na mesma revisão fb06551',
    source: mutationResult,
  }
}

export const automation: GoalAreaDefinition = {
  id: 'automation',
  label: 'Automação de testes',
  description: 'Execução do plano, força das asserções, detecção e repetibilidade.',
  goals: [
    {
      id: 'automation-executable',
      label: 'Testes previstos que rodaram na versão correta',
      description:
        'Dos testes previstos no plano, quantos foram entregues e rodaram na versão correta?',
      formula:
        'Oportunidades do plano com teste que roda no controle ÷ oportunidades do plano independente congelado antes da geração.',
      target: { direction: 'at-least', percent: 98, authority: 'proposed', minimumSample: null },
      evidence: {
        current: {
          numerator: 9,
          denominator: 10,
          unit: 'critérios da API previstos no plano',
          label: 'Rodada 21 · plano recontado no piloto 24',
          date: '2026-12-16',
          scope: 'API de locação no controle correto, um simulador',
          source: round24,
        },
        qualification: 'scoped',
      },
      sources: [round24, apiBook],
      blockers: [
        'O plano previa 10 testes. Houve 9 execuções no controle e um teste ausente, que segue no denominador. A amostra cobre uma única API simulada.',
      ],
    },
    {
      id: 'automation-mutation',
      label: 'Alterações no código detectadas pelos testes',
      description:
        'Quantas das pequenas alterações feitas de propósito no código fizeram a suíte falhar?',
      formula:
        'Mutantes mortos ÷ mutantes gerados, incluindo sobreviventes e o equivalente identificado no piloto.',
      target: { direction: 'at-least', percent: 85, authority: 'proposed', minimumSample: null },
      evidence: {
        current: mutationCount(125, 'Seleção ampliada'),
        qualification: 'scoped',
        pair: {
          previous: mutationCount(118, 'Seleção de referência'),
          note: 'Mesmos 126 mutantes e mesma revisão. A comparação mede a seleção de testes.',
        },
      },
      sources: [mutationResult, mutationDesign],
      blockers: [
        'Piloto em dois módulos do QA Intelligence. O ensaio periódico usa 80% no total e 90% no arquivo crítico. A meta de 85% é uma proposta para um escopo mais amplo.',
      ],
    },
    {
      id: 'automation-detection',
      label: 'Regressões de API detectadas',
      description:
        'Em quantos casos de API o mesmo teste passou na versão correta e falhou pelo motivo esperado na versão com defeito?',
      formula:
        'Oportunidades em que a mesma spec passou no controle e falhou no efeito previsto ÷ oportunidades de API planejadas, incluindo ausências.',
      target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: null },
      evidence: {
        current: automationCount(
          147,
          150,
          'oportunidades previstas de API',
          'Cinco sistemas simulados, três gerações por família',
        ),
        qualification: 'scoped',
      },
      sources: [round21, criteria, apiBook],
      blockers: [
        'A rodada foi medida com simuladores e usou M02. O protocolo B02 exige amostra própria com 100 famílias, oito sistemas, três reservados e 20 famílias históricas.',
      ],
    },
    {
      id: 'automation-instability',
      label: 'Testes de API que mudam de resultado',
      description:
        'Em quantas séries o resultado mudou ao rodar o mesmo teste dez vezes na versão correta?',
      formula:
        'Resultado parcial = séries que mudaram de resultado ÷ séries de API concluídas. Cada série tem dez execuções. A decisão exige as 100 séries previstas.',
      target: { direction: 'at-most', percent: 1, authority: 'proposed', minimumSample: 100 },
      evidence: {
        current: {
          ...automationCount(
            0,
            98,
            'séries de API concluídas',
            'Cinco sistemas simulados, duas primeiras gerações por família',
          ),
          plannedDenominator: 100,
        },
        qualification: 'blocked',
      },
      sources: [round21, criteria],
      blockers: [
        'Zero oscilações em 98 séries concluídas. Faltam duas séries completas no universo de 100. O protocolo M04 retém a decisão quando há séries incompletas.',
      ],
    },
    {
      id: 'automation-m02',
      label: 'M02 · regressões detectadas em tela e API',
      description:
        'Dos casos de tela e API da rodada 21, em quantos o mesmo teste passou na versão correta e detectou o defeito esperado?',
      formula: 'Detecções corretas com a mesma spec ÷ oportunidades previstas de tela e API.',
      target: { direction: 'at-least', percent: 90, authority: 'frozen', minimumSample: 300 },
      evidence: {
        current: automationCount(
          297,
          300,
          'oportunidades previstas em tela e API',
          'Cinco sistemas simulados, 100 famílias em três gerações',
        ),
        qualification: 'complete',
      },
      sources: [criteria, round21],
      blockers: [
        'M02 atingiu os pisos nos simuladores, incluindo 36 de 36 críticos. A avaliação conjunta da rodada permaneceu reprovada em rastreabilidade.',
      ],
    },
    {
      id: 'automation-m08',
      label: 'M08 · tentativas registradas no mapa de cobertura',
      description:
        'Quantas das tentativas previstas na rodada 21 ficaram registradas exatamente uma vez no mapa?',
      formula: 'Tentativas reconciliadas exatamente uma vez ÷ tentativas previstas.',
      target: { direction: 'at-least', percent: 100, authority: 'frozen', minimumSample: 100 },
      evidence: {
        current: automationCount(
          198,
          200,
          'tentativas previstas em tela e API',
          'Mapa da rodada 21 recontado no piloto 24',
        ),
        qualification: 'complete',
      },
      sources: [criteria, round21, round24],
      blockers: [
        'A ausência de duas tentativas reprovou a rastreabilidade. O novo gate baseado no plano independente detectou a ausência e manteve o placar em 198 de 200.',
      ],
    },
  ],
}
