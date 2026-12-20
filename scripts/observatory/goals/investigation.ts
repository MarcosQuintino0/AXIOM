import type { GoalAreaDefinition, GoalCount, GoalEvidence, OrbitGoalSource } from './types.js'

const criteria = {
  label: 'Critérios internos de investigação',
  path: 'docs/criterios-excelencia.md',
}
const round50 = { label: 'Validação V9 · rodada 50', path: 'docs/validacao-v9.md' }
const history = { label: 'Histórico da rodada 50', path: 'evals/observatory/history/v9-50.json' }
const f3 = {
  label: 'EXP-0013 · resultado em laboratório aberto',
  path: 'evals/results/investigacao-f3.md',
}
const f3Protocol = { label: 'EXP-0013 · protocolo', path: 'evals/experiments/EXP-0013.md' }

const developmentOnly =
  'Amostra de desenvolvimento. A avaliação de excelência exige 100 famílias, cinco sistemas, dez controles e três investigações independentes por alvo.'

function roundReport(
  numerator: number,
  denominator: number,
  unit: string,
  label: string,
): GoalCount {
  return {
    numerator,
    denominator,
    unit,
    label,
    date: '2026-12-13',
    scope: 'V9, rodada 50, desenvolvimento em quatro sistemas com três sessões por alvo',
    source: round50,
  }
}

function roundPair(
  current: [number, number],
  alternative: [number, number],
  unit: string,
): GoalEvidence {
  return {
    current: roundReport(...current, unit, '43.1 · referência da rodada'),
    qualification: 'scoped',
    pair: {
      previous: roundReport(...alternative, unit, '47.1 · proposta avaliada'),
      note: 'Alternativas na mesma rodada. A orientação experimental não chegou às sessões.',
    },
  }
}

function discoveryCount(label: string): GoalCount {
  return {
    numerator: 2,
    denominator: 8,
    unit: 'oportunidades elegíveis com defeito',
    label,
    date: '2026-12-19',
    scope: 'EXP-0013, modalidade livre, dois simuladores e quatro controles por braço',
    source: f3,
  }
}

const v9Sources: OrbitGoalSource[] = [criteria, round50, history]

export const investigation: GoalAreaDefinition = {
  id: 'investigation',
  label: 'Investigação funcional',
  description: 'Descoberta de defeitos, consistência e qualidade da prova.',
  goals: [
    {
      id: 'investigation-detection',
      label: 'Defeitos encontrados em exploração livre',
      description:
        'Nos casos com um defeito conhecido pelo avaliador, em quantos a exploração livre encontrou esse defeito?',
      formula:
        'Acertos com efeito demonstrado ÷ oportunidades elegíveis com defeito. Os controles ficam fora da conta.',
      target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: 300 },
      sources: [criteria, f3, f3Protocol],
      evidence: {
        current: discoveryCount('B · referência do experimento'),
        qualification: 'scoped',
        pair: {
          previous: discoveryCount('P2 · política opcional'),
          note: 'Mesmo recorte, dois acertos por braço. Houve dois ganhos críticos e duas perdas não críticas na P2. Cada braço omitiu outro crítico.',
        },
      },
      blockers: [developmentOnly],
    },
    {
      id: 'investigation-critical',
      label: 'Defeitos críticos encontrados',
      description:
        'Em quantos casos classificados como críticos a investigação encontrou o defeito esperado?',
      formula:
        'Acertos em alvos críticos ÷ oportunidades elegíveis com alvo classificado como crítico antes da rodada.',
      target: { direction: 'at-least', percent: 100, authority: 'proposed', minimumSample: null },
      sources: [criteria, f3, f3Protocol],
      blockers: [
        'O EXP-0013 relata alvo crítico omitido em ambos os braços. O resultado público omite o total de oportunidades críticas para calcular a taxa.',
      ],
    },
    {
      id: 'investigation-precision',
      label: 'Relatos confirmados na revisão',
      description:
        'Entre os relatos que a revisão confirmou ou refutou, quantos foram confirmados?',
      formula:
        'Confirmados ÷ (confirmados + refutados). Inconclusivos e duplicatas ficam em contagens próprias.',
      target: { direction: 'at-least', percent: 98, authority: 'proposed', minimumSample: null },
      sources: v9Sources,
      evidence: roundPair([8, 8], [7, 7], 'relatos confirmados ou refutados, sem duplicatas'),
      blockers: [developmentOnly],
    },
    {
      id: 'investigation-reproduction',
      label: 'Relatos reproduzidos por outro avaliador',
      description:
        'Dos relatos enviados para reprodução, quantos foram reproduzidos por um avaliador independente?',
      formula:
        'Relatos reproduzidos ÷ relatos distintos encaminhados para reprodução, incluindo inconclusivos.',
      target: { direction: 'at-least', percent: 98, authority: 'proposed', minimumSample: null },
      sources: v9Sources,
      evidence: roundPair([8, 8], [7, 7], 'relatos distintos encaminhados para reprodução'),
      blockers: [developmentOnly],
    },
    {
      id: 'investigation-stability',
      label: 'Defeitos encontrados em todas as tentativas',
      description:
        'Quantos defeitos esperados foram encontrados em todas as investigações previstas?',
      formula:
        'Alvos encontrados em todas as repetições ÷ alvos elegíveis. Cada alvo conta uma vez.',
      target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: 100 },
      sources: v9Sources,
      evidence: roundPair([2, 3], [2, 3], 'alvos elegíveis'),
      blockers: [developmentOnly],
    },
    {
      id: 'investigation-inconclusive',
      label: 'Relatos sem decisão conclusiva',
      description:
        'Quantos relatos ficaram sem prova suficiente para a revisão confirmar ou refutar o defeito?',
      formula: 'Relatos inconclusivos ÷ relatos avaliados sem duplicatas.',
      target: { direction: 'at-most', percent: 2, authority: 'proposed', minimumSample: null },
      sources: v9Sources,
      evidence: roundPair([0, 8], [0, 7], 'relatos avaliados sem duplicatas'),
      blockers: [developmentOnly],
    },
  ],
}
