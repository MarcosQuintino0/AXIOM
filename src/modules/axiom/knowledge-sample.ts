/** Synthetic rules and sources of the demonstration clinic. Nothing here is read from disk. */
import { type KnowledgeModel, type Rule, sortRules, type Source } from './knowledge-rules.js'

const version = 'lab-1'

interface Example {
  id: string
  title: string
  area: string
  repository: 'demo/api' | 'demo/web'
  reviewed: string
  seen: [text: string, origin: string]
  sources: string[]
}

const common = (example: Example) => ({
  id: example.id,
  title: example.title,
  area: example.area,
  repository: example.repository,
  reviewed: example.reviewed,
  sources: example.sources,
  observed: [{ text: example.seen[0], origin: example.seen[1], stale: false }],
  version,
  stale: false,
  blocked: false,
  contests: [],
})

const approved = (example: Example & { text: string; origin: string }): Rule => ({
  ...common(example),
  state: 'approved',
  approved: { text: example.text, origin: example.origin },
  matched: true,
})

const divergence: Rule = {
  ...common({
    id: 'R01',
    title: 'Teto dos benefícios somados',
    area: 'Cobrança',
    repository: 'demo/api',
    reviewed: '2026-12-23T14:20:00',
    seen: [
      'A API cobrou R$ 140 por um procedimento de R$ 200 com convênio de 20% e benefício de R$ 20.',
      'Chamado 1846 · Reprodução em duas tentativas',
    ],
    sources: ['manual', 'api', 'tickets'],
  }),
  state: 'divergence',
  approved: {
    text: 'A soma do convênio e dos benefícios não pode passar de R$ 50 por cobrança.',
    origin: 'Manual de cobrança · § 2.1',
  },
}

const hypothesis: Rule = {
  ...common({
    id: 'R02',
    title: 'Valor do desconto visível no resumo',
    area: 'Atendimento',
    repository: 'demo/web',
    reviewed: '2026-12-23T11:05:00',
    seen: ['A tela do resumo mostra apenas o total.', 'Tela de resumo · Campo ausente'],
    sources: ['tickets', 'web'],
  }),
  state: 'hypothesis',
  hypothesis: {
    text: 'O resumo do procedimento deve mostrar o valor do desconto separado do total.',
    origin: 'Chamado 1845 · Total apresentado no recibo',
    fromAi: true,
  },
}

const confirmed: Rule[] = [
  approved({
    id: 'R03',
    title: 'Percentual sobre o valor original',
    area: 'Cobrança',
    repository: 'demo/api',
    reviewed: '2026-12-22T16:10:00',
    text: 'O percentual do convênio é calculado sobre o valor original do procedimento.',
    origin: 'Manual de cobrança · § 1.2',
    seen: [
      'A API devolveu R$ 160 para um procedimento de R$ 200 com 20%.',
      'Chamado 1843 · Consulta do valor líquido',
    ],
    sources: ['manual', 'api', 'tickets'],
  }),
  approved({
    id: 'R04',
    title: 'Total do recibo com desconto',
    area: 'Recibo',
    repository: 'demo/web',
    reviewed: '2026-12-22T15:42:00',
    text: 'O recibo mostra o total já com o desconto aplicado.',
    origin: 'Manual de atendimento · § 3.1',
    seen: [
      'O recibo de um procedimento de R$ 200 mostrou R$ 160.',
      'Tela de recibo · Desconto de 20%',
    ],
    sources: ['manual', 'web'],
  }),
  approved({
    id: 'R05',
    title: 'Fila restrita à unidade',
    area: 'Atendimento',
    repository: 'demo/web',
    reviewed: '2026-12-20T09:30:00',
    text: 'Cada atendente vê apenas a fila da própria unidade.',
    origin: 'Manual de atendimento · § 1.4',
    seen: [
      'A tela listou somente os pacientes da unidade escolhida.',
      'Tela de fila · Duas unidades de exemplo',
    ],
    sources: ['manual', 'web'],
  }),
  approved({
    id: 'R06',
    title: 'Desconto simples em cobrança nova',
    area: 'Cobrança',
    repository: 'demo/api',
    reviewed: '2026-12-19T16:35:00',
    text: 'Uma cobrança nova de R$ 200 com convênio de 20% custa R$ 160.',
    origin: 'Manual de cobrança · § 1.1',
    seen: ['A API cobrou R$ 160 na cobrança nova.', 'API · Teste de desconto simples'],
    sources: ['manual', 'api'],
  }),
]

const source = (
  id: string,
  name: string,
  detail: string,
  look: Pick<Source, 'kind' | 'icon' | 'tone'>,
): Source => ({ id, name, detail, ...look, read: true, reading: 'Lida' })

const sources: Source[] = [
  source('manual', 'Manuais da Clínica Demo', 'Cobrança e atendimento', {
    kind: 'Documentação',
    icon: 'doc',
    tone: 'pass',
  }),
  source('api', 'demo/api', 'Backend', { kind: 'Código', icon: 'api', tone: 'run' }),
  source('web', 'demo/web', 'Frontend', { kind: 'Código', icon: 'web', tone: 'pass' }),
  source('tickets', 'Chamados de exemplo', '1843, 1845 e 1846', {
    kind: 'Chamados',
    icon: 'list',
    tone: 'run',
  }),
]

/** A fresh copy of the example, so that no screen can change the next reading. */
export function knowledgeSample(): KnowledgeModel {
  return structuredClone({
    rules: sortRules([divergence, hypothesis, ...confirmed]),
    sources,
    version,
    asOf: '2026-12-23',
    revision: 1,
    sample: true,
  })
}
