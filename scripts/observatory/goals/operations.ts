import type { GoalAreaDefinition, GoalCount } from './types.js'

const securityScope = { label: 'Escopo dos testes defensivos', path: 'docs/seguranca/escopo.md' }
const orchestrationResults = {
  label: 'EXP-0009 · resumo publicado',
  path: 'evals/results/operacao-20261219.md',
}
const orchestrationProtocol = {
  label: 'EXP-0009 · critérios congelados',
  path: 'evals/experiments/EXP-0009.md',
}
const readiness = {
  label: 'EXP-0012 · resultado de prontidão',
  path: 'evals/results/prontidao-20261219.md',
}
const readinessProtocol = { label: 'EXP-0012 · protocolo', path: 'evals/experiments/EXP-0012.md' }

export const security: GoalAreaDefinition = {
  id: 'security',
  label: 'Segurança defensiva',
  description: 'Escopo autorizado e avaliação de controles defensivos.',
  availabilityNote:
    'Pendente. O acervo deste painel traz regras de escopo, sem uma série de avaliação comparável com numerador, denominador e limiar revisados.',
  sources: [securityScope],
  goals: [],
}

function orchestrationCount(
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
    date: '2026-12-19',
    scope: 'EXP-0009 · avaliação controlada em dois sistemas locais',
    source: orchestrationResults,
  }
}

export const orchestration: GoalAreaDefinition = {
  id: 'orchestration',
  label: 'Núcleo de orquestração',
  description: 'Preservação da intenção no encaminhamento e decisões sustentadas por prova.',
  availabilityNote:
    'O EXP-0009 registrou dois pisos para uma comparação específica. O resultado manteve a entrada de referência.',
  sources: [orchestrationProtocol, orchestrationResults],
  goals: [
    {
      id: 'orchestration-intent',
      label: 'EXP-0009 · pedidos com todos os objetivos certos',
      description:
        'Em quantos pedidos inéditos o encaminhamento conservou todos os objetivos solicitados sem acrescentar outros?',
      formula: 'Pedidos com conjunto exato de objetivos validados ÷ 24 pedidos inéditos avaliados.',
      target: {
        direction: 'at-least',
        percent: (23 / 24) * 100,
        authority: 'frozen',
        minimumSample: 24,
        fraction: { numerator: 23, denominator: 24 },
      },
      evidence: {
        current: orchestrationCount(20, 24, 'pedidos inéditos', 'A · referência'),
        qualification: 'complete',
        pair: {
          previous: orchestrationCount(2, 24, 'pedidos inéditos', 'B · candidata à época'),
          note: 'Mesmos pedidos. O placar usa o fluxo completo, incluindo a validação, e preserva falhas técnicas no denominador.',
        },
      },
      sources: [orchestrationProtocol, orchestrationResults],
      blockers: [
        'Os dois braços ficaram abaixo do piso de interpretação. A candidata não foi promovida.',
      ],
    },
    {
      id: 'orchestration-supported-decisions',
      label: 'EXP-0009 · decisões sustentadas por prova',
      description:
        'Em quantas das 12 missões o avaliador recebeu uma decisão correta com prova verificável?',
      formula:
        'Decisões sustentadas por prova ÷ 12 missões previstas, incluindo tentativas que ficaram sem conclusão.',
      target: {
        direction: 'at-least',
        percent: (11 / 12) * 100,
        authority: 'frozen',
        minimumSample: 12,
        fraction: { numerator: 11, denominator: 12 },
      },
      evidence: {
        current: orchestrationCount(10, 12, 'missões pareadas', 'A · referência'),
        qualification: 'complete',
        pair: {
          previous: orchestrationCount(6, 12, 'missões pareadas', 'B · candidata à época'),
          note: 'Estado restaurado entre os braços, ordem alternada e julgamento sem identificar a versão.',
        },
      },
      sources: [orchestrationProtocol, orchestrationResults],
      blockers: [
        'O critério exigia também os seis críticos e as duas lacunas. Cada braço comprovou cinco críticos, com uma perda e um ganho na candidata.',
      ],
    },
  ],
}

export const harness: GoalAreaDefinition = {
  id: 'harness',
  label: 'Infraestrutura de execução (Harness)',
  description:
    'Prontidão do cliente, controle da fila e consistência dos recibos durante a execução.',
  availabilityNote:
    'A qualificação de quatro missões ficou incompleta. A primeira missão ultrapassou o teto de 1,3 milhão de tokens e interrompeu o lote. O adendo ficou em série própria.',
  sources: [readinessProtocol, readiness],
  goals: [
    {
      id: 'harness-equivalent-retries',
      label: 'EXP-0012 · tentativas repetidas após bloqueio',
      description:
        'Depois da primeira falha que bloqueou a fila, quantas tentativas equivalentes ainda foram iniciadas?',
      formula:
        'Tentativas equivalentes disparadas após o bloqueio ÷ tentativas equivalentes previstas após o bloqueio.',
      target: { direction: 'at-most', percent: 0, authority: 'frozen', minimumSample: null },
      evidence: {
        current: {
          numerator: 0,
          denominator: 2,
          unit: 'tentativas equivalentes após o bloqueio',
          label: 'Fila da sonda do Codex',
          date: '2026-12-19',
          scope: 'EXP-0012, uma configuração com bloqueio antes da leitura do recibo',
          source: readiness,
        },
        qualification: 'complete',
      },
      sources: [readinessProtocol, readiness],
      blockers: [
        'A fila cancelou as duas tentativas no recorte publicado. A causa interna do bloqueio ficou desconhecida e a qualificação geral não avançou.',
      ],
    },
  ],
}
