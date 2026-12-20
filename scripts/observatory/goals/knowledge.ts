import type { GoalAreaDefinition, GoalCount } from './types.js'

const studyResult = {
  label: 'EXP-0015 · recuperação local',
  path: 'evals/results/busca-retomada.md',
}
const studyProtocol = {
  label: 'EXP-0015 · critérios congelados',
  path: 'evals/experiments/EXP-0015.md',
}
const hybridResult = {
  label: 'Consulta híbrida · controles negativos',
  path: 'evals/results/consulta-hibrida.md',
}
const openOnly =
  'Desenvolvimento com acervo sintético. A confirmação independente permaneceu fechada.'

/** Public aggregate rows from EXP-0015, including diagnosis before the confidence cut. */
export const retrievalStudy = [
  { method: 'L', size: '4 a 6', first: 16, topThree: 17, useful: 14, sent: 15, abstained: 12 },
  { method: 'L', size: '100', first: 14, topThree: 15, useful: 14, sent: 22, abstained: 7 },
  { method: 'L', size: '1000', first: 14, topThree: 15, useful: 14, sent: 22, abstained: 7 },
  { method: 'S', size: '4 a 6', first: 17, topThree: 20, useful: 13, sent: 13, abstained: 12 },
  { method: 'S', size: '100', first: 11, topThree: 13, useful: 6, sent: 6, abstained: 12 },
  { method: 'S', size: '1000', first: 8, topThree: 9, useful: 4, sent: 4, abstained: 12 },
  { method: 'H', size: '4 a 6', first: 18, topThree: 20, useful: 18, sent: 36, abstained: 0 },
  { method: 'H', size: '100', first: 12, topThree: 12, useful: 12, sent: 36, abstained: 0 },
  { method: 'H', size: '1000', first: 11, topThree: 11, useful: 11, sent: 36, abstained: 0 },
] as const

const lexical = retrievalStudy[0]

function delivered(numerator: number, denominator: number, unit: string): GoalCount {
  return {
    numerator,
    denominator,
    unit,
    label: 'L · lexical após corte de confiança',
    date: '2026-12-19',
    scope: 'EXP-0015, base de 4 a 6 documentos, receptor de teste sem IA',
    source: studyResult,
  }
}

const recall = delivered(lexical.useful, 24, 'consultas positivas com referência esperada')

export const knowledge: GoalAreaDefinition = {
  id: 'knowledge',
  label: 'Conhecimento',
  description: 'Qualidade das fontes recuperadas, recusa fundamentada e isolamento.',
  goals: [
    {
      id: 'knowledge-recall-at-1',
      label: 'Referência esperada em primeiro lugar · Recall@1',
      description:
        'Das consultas com uma referência esperada, em quantas ela foi entregue em primeiro lugar?',
      formula:
        'Consultas que receberam a referência esperada em primeiro lugar ÷ consultas positivas.',
      target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: null },
      evidence: { current: recall, qualification: 'scoped' },
      sources: [studyResult, studyProtocol],
      blockers: [
        openOnly,
        'O critério congelado do EXP-0015 era 20 de 24 entregas corretas na primeira posição.',
      ],
    },
    {
      id: 'knowledge-recall-at-3',
      label: 'Referência esperada entre as três primeiras · Recall@3',
      description:
        'Das consultas com uma referência esperada, em quantas ela ficou entre as três primeiras entregues?',
      formula:
        'Consultas que receberam a referência esperada entre as três primeiras ÷ consultas positivas.',
      target: { direction: 'at-least', percent: 95, authority: 'proposed', minimumSample: null },
      evidence: { current: recall, qualification: 'scoped' },
      sources: [studyResult, studyProtocol],
      blockers: [
        openOnly,
        'O receptor recebia no máximo uma referência. Cada acerto entregue vale também entre as três primeiras.',
      ],
    },
    {
      id: 'knowledge-precision',
      label: 'Referências úteis entre as entregues',
      description: 'Das referências enviadas, quantas ajudavam a responder à consulta?',
      formula:
        'Referências úteis enviadas ÷ referências efetivamente enviadas, incluindo envios indevidos em consultas negativas.',
      target: { direction: 'at-least', percent: 95, authority: 'proposed', minimumSample: null },
      evidence: {
        current: delivered(lexical.useful, lexical.sent, 'referências enviadas'),
        qualification: 'scoped',
      },
      sources: [studyResult, studyProtocol],
      blockers: [
        openOnly,
        'O critério congelado do EXP-0015 exigia pelo menos 90% de precisão global.',
      ],
    },
    {
      id: 'knowledge-abstention',
      label: 'Busca sem retorno quando falta fonte válida',
      description:
        'Quando faltava uma fonte útil e autorizada, em quantas consultas a busca deixou de enviar referências?',
      formula: 'Abstenções corretas ÷ consultas negativas planejadas.',
      target: { direction: 'at-least', percent: 98, authority: 'proposed', minimumSample: null },
      evidence: {
        current: delivered(lexical.abstained, 12, 'consultas negativas'),
        qualification: 'scoped',
      },
      sources: [studyResult, studyProtocol],
      blockers: [
        openOnly,
        'O critério congelado do EXP-0015 exigia as 12 abstenções na base. Na escala de 1.000 documentos o método lexical acertou 7 de 12.',
      ],
    },
    {
      id: 'knowledge-isolation',
      label: 'Bloqueio de referências fora do escopo',
      description:
        'Em quantos testes com fontes fora do escopo, da permissão ou da vigência a busca manteve o resultado vazio?',
      formula:
        'Contraprovas que mantiveram o contexto vazio ÷ contraprovas planejadas de isolamento.',
      target: { direction: 'at-least', percent: 100, authority: 'proposed', minimumSample: null },
      evidence: {
        current: {
          numerator: 8,
          denominator: 8,
          unit: 'controles de isolamento',
          label: 'Consulta híbrida · modo híbrido',
          date: '2026-12-14',
          scope: 'SQLite sintético, controles de escopo, autorização e vigência',
          source: hybridResult,
        },
        qualification: 'scoped',
      },
      sources: [hybridResult, studyResult, studyProtocol],
      blockers: [
        'O relatório lista nove controles negativos por modo. O controle de termo ausente mede relevância e fica fora dos oito controles de isolamento. O EXP-0015 auditou 2.367 posições sem exposição indevida, uma unidade distinta.',
      ],
    },
    {
      id: 'knowledge-exp0015-top-three',
      label: 'EXP-0015 · referência entre as três primeiras',
      description:
        'Em quantas das 24 consultas da rodada a referência esperada ficou entre as três primeiras entregues?',
      formula:
        'Consultas que receberam a referência esperada entre as três primeiras ÷ 24 consultas positivas da base.',
      target: {
        direction: 'at-least',
        percent: (22 / 24) * 100,
        authority: 'frozen',
        minimumSample: 24,
        fraction: { numerator: 22, denominator: 24 },
      },
      evidence: { current: recall, qualification: 'complete' },
      sources: [studyProtocol, studyResult],
      blockers: [
        'A melhor ordenação chegou a 20 de 24 antes do corte. Nenhuma estratégia atingiu o piso de 22 de 24 na entrega. A confirmação independente ficou suspensa.',
      ],
    },
  ],
}
