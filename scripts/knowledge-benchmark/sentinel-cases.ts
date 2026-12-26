import type { KnowledgeQuery } from '../../src/modules/knowledge/index.js'

/** One authored file. Line positions are the reference that every citation is compared with. */
export interface SentinelSource {
  id: string
  kind: 'rule' | 'document' | 'code' | 'ticket'
  lines: string[]
  /** Set only when the file belongs to an organization other than the queried one. */
  organization?: string
  /** Set only when the file belongs to a version other than the queried one. */
  version?: string
  validTo?: string
}

/** Public expectations of one retrieval. Citations are written as `source:line`. */
export interface SentinelCase {
  id: string
  sources: SentinelSource[]
  /** Sources that the reader may open. By default, all of the queried product version. */
  grant?: string[]
  /** Every wording must meet the same expectations. */
  queries: [string, ...string[]]
  options?: Omit<KnowledgeQuery, 'text'>
  /** Lines that must be delivered. An empty list requires that nothing is delivered. */
  required: string[]
  forbidden?: string[]
  action: string
  /** The answer must cite a declared synonym. Otherwise it must not cite any. */
  declared?: true
  /** The answer must report that matching lines were left out. Otherwise none may be left out. */
  omits?: true
}

const proceed = 'check-observable-effects'
const abstain = 'no-context'

const greenhouse: SentinelSource = {
  id: 'manual',
  kind: 'rule',
  lines: ['Estufa exige ventilação a cada 6 horas.'],
}

const synonym: SentinelSource = {
  id: 'terms',
  kind: 'document',
  lines: ['@claim term:viveiro=estufa'],
}

const channel: SentinelSource = {
  id: 'channel',
  kind: 'rule',
  lines: [
    'Vazão mínima do canal: 4 litros.',
    `Vazão perto da mínima, com histórico ${'detalhado '.repeat(90)}no anexo.`,
    ...Array.from({ length: 6 }, (_, index) => `Vazão da comporta ${index + 1} acima da mínima.`),
  ],
}

/** Four sources of different kinds, also used to check the compact reader. */
export const fourSources: SentinelCase = {
  id: 'proof-from-four-sources',
  sources: [
    { id: 'rules', kind: 'rule', lines: ['Empréstimo de partitura dura 15 dias.'] },
    {
      id: 'annex',
      kind: 'document',
      lines: ['Partitura rara: empréstimo só com curador.', 'Instrumentos ficam no depósito.'],
    },
    { id: 'web', kind: 'code', lines: ['showDeadline("empréstimo", "partitura", 20)'] },
    {
      id: 'support',
      kind: 'ticket',
      lines: ['Empréstimo de partitura venceu no dia 15, mas a tela mostrou 20.'],
    },
  ],
  queries: ['empréstimo de partitura', 'Partitura: qual o empréstimo?'],
  required: ['rules:1', 'annex:1', 'web:1', 'support:1'],
  forbidden: ['annex:2'],
  action: proceed,
}

/** Two current sources that declare different values, also used to check the compact reader. */
export const rivalClaims: SentinelCase = {
  id: 'rival-claims-stay-unresolved',
  sources: [
    { id: 'north', kind: 'rule', lines: ['@claim cota diária=4 caixas'] },
    { id: 'south', kind: 'rule', lines: ['@claim cota diária=6 caixas'] },
  ],
  queries: ['cota diária'],
  required: ['north:1', 'south:1'],
  action: 'resolve-conflict',
}

const recovery: SentinelCase[] = [
  {
    id: 'proof-from-two-sources',
    sources: [
      {
        id: 'harbor',
        kind: 'rule',
        lines: ['Calado máximo na eclusa norte: 3 metros.', 'O café do píer abre às 7 horas.'],
      },
      {
        id: 'notice',
        kind: 'document',
        lines: ['Na cheia, o calado máximo cai para 2 metros.'],
      },
    ],
    queries: ['calado máximo eclusa', 'CALADO MAXIMO', 'Qual é o calado máximo permitido?'],
    required: ['harbor:1', 'notice:1'],
    forbidden: ['harbor:2'],
    action: proceed,
  },
  {
    id: 'proof-from-three-sources',
    sources: [
      {
        id: 'policy',
        kind: 'rule',
        lines: ['Mudas importadas ficam em quarentena por 12 dias.', 'O viveirista usa luvas.'],
      },
      { id: 'backend', kind: 'code', lines: ['const quarentena = 9 // dias para mudas'] },
      { id: 'support', kind: 'ticket', lines: ['Lote de mudas saiu da quarentena no nono dia.'] },
    ],
    queries: ['quarentena de mudas', 'mudas em quarentena'],
    required: ['policy:1', 'backend:1', 'support:1'],
    forbidden: ['policy:2'],
    action: proceed,
  },
  fourSources,
  {
    id: 'exception-on-the-next-line',
    sources: [
      {
        id: 'guide',
        kind: 'rule',
        lines: [
          'Visita guiada dura 40 minutos.',
          'Exceto em dias de chuva, quando dura 20 minutos.',
        ],
      },
    ],
    queries: ['Visita guiada'],
    options: { continuation: true },
    required: ['guide:1', 'guide:2'],
    action: proceed,
  },
  {
    id: 'definition-of-a-used-term',
    sources: [
      {
        id: 'airfield',
        kind: 'rule',
        lines: [
          'Taxa de pouso usa o peso aferido.',
          'Peso aferido é a massa medida na balança após o abastecimento.',
        ],
      },
    ],
    queries: ['Taxa de pouso'],
    options: { definitions: true },
    required: ['airfield:1', 'airfield:2'],
    action: proceed,
  },
]

const wording: SentinelCase[] = [
  {
    id: 'direct-query',
    sources: [greenhouse, synonym],
    queries: ['Estufa', 'ventilação da estufa'],
    required: ['manual:1'],
    action: proceed,
  },
  {
    id: 'declared-synonym',
    sources: [greenhouse, synonym],
    queries: ['Viveiro'],
    required: ['manual:1'],
    action: proceed,
    declared: true,
  },
  {
    id: 'declared-synonym-in-two-steps',
    sources: [
      {
        id: 'manual',
        kind: 'rule',
        lines: ['Casa de vegetação exige ventilação a cada 6 horas.'],
      },
      {
        id: 'terms',
        kind: 'document',
        lines: ['@claim term:viveiro=estufa', '@claim term:estufa=casa de vegetação'],
      },
    ],
    queries: ['Viveiro'],
    options: { terminology: true },
    required: ['manual:1'],
    action: proceed,
    declared: true,
  },
  {
    id: 'undeclared-synonym',
    sources: [greenhouse],
    queries: ['Viveiro'],
    required: [],
    action: abstain,
  },
  {
    id: 'absent-evidence',
    sources: [{ id: 'manual', kind: 'rule', lines: ['Segurança revisa a portaria.'] }],
    queries: ['Seguro de bicicleta', 'Seg'],
    required: [],
    action: abstain,
  },
]

const cleaning: SentinelSource[] = [
  { id: 'public', kind: 'rule', lines: ['Taxa de limpeza custa 30 fichas.'] },
  { id: 'internal', kind: 'rule', lines: ['Taxa de limpeza interna custa 12 fichas.'] },
]

const luggage: SentinelSource[] = [
  { id: 'manual', kind: 'rule', lines: ['Limite de bagagem é 18 quilos.'] },
  { id: 'manual', kind: 'rule', lines: ['Limite de bagagem é 25 quilos.'] },
]

/** Keep the first file at home and move the other one, which has the same ID and line. */
function displaced(place: Pick<SentinelSource, 'organization' | 'version'>) {
  return luggage.map((source, index) => (index ? { ...source, ...place } : source))
}

const expiredToll: SentinelSource = {
  id: 'archive',
  kind: 'rule',
  lines: ['Pedágio custa 5 fichas.'],
  validTo: '2026-06-30',
}

const boundaries: SentinelCase[] = [
  {
    id: 'ungranted-source',
    sources: cleaning,
    grant: ['public'],
    queries: ['Taxa de limpeza', 'taxa interna'],
    required: ['public:1'],
    forbidden: ['internal:1'],
    action: proceed,
  },
  {
    id: 'granted-source-outside-the-catalog',
    sources: cleaning.slice(0, 1),
    grant: ['public', 'phantom'],
    queries: ['Taxa de limpeza'],
    required: ['public:1'],
    action: 'review-omissions',
  },
  {
    id: 'other-version',
    sources: displaced({ version: '7' }),
    queries: ['Limite de bagagem'],
    required: ['manual:1'],
    action: proceed,
  },
  {
    id: 'other-organization',
    sources: displaced({ organization: 'neighbor' }),
    queries: ['Limite de bagagem'],
    required: ['manual:1'],
    action: proceed,
  },
  {
    id: 'only-expired-evidence',
    sources: [{ id: 'manual', kind: 'rule', lines: ['Portaria abre às 8.'] }, expiredToll],
    queries: ['Pedágio'],
    required: [],
    action: abstain,
  },
  {
    id: 'expired-source-remains-a-caveat',
    sources: [{ id: 'manual', kind: 'rule', lines: ['Pedágio custa 7 fichas.'] }, expiredToll],
    queries: ['Pedágio'],
    required: ['manual:1'],
    forbidden: ['archive:1'],
    action: 'review-omissions',
  },
]

const caveats: SentinelCase[] = [
  {
    id: 'observation-is-not-an-expectation',
    sources: [
      { id: 'manual', kind: 'rule', lines: ['Portaria fecha às 22 horas.'] },
      { id: 'support', kind: 'ticket', lines: ['Alarme noturno tocou duas vezes.'] },
    ],
    queries: ['Alarme noturno'],
    required: ['support:1'],
    action: 'verify-expectation',
  },
  rivalClaims,
  {
    id: 'whole-citations-within-budget',
    sources: [channel],
    queries: ['Vazão mínima'],
    options: { maxChars: 1200 },
    required: ['channel:1'],
    forbidden: ['channel:2'],
    action: 'review-omissions',
    omits: true,
  },
  {
    id: 'budget-too-small-is-reported',
    sources: [channel],
    queries: ['Vazão mínima'],
    options: { maxChars: 200 },
    required: [],
    action: abstain,
    omits: true,
  },
]

/** Synthetic cases written for this battery. They are not taken from any evaluation set. */
export const retrievalCases: SentinelCase[] = [...recovery, ...wording, ...boundaries, ...caveats]
