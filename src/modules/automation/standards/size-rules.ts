/** Advisory size metrics, thresholds and the Portuguese guidance shown with each finding. */
export const METRICS = [
  'spec-lines',
  'test-lines',
  'support-lines',
  'function-lines',
  'spec-cases',
] as const

export type Metric = (typeof METRICS)[number]

export const THRESHOLDS: Record<Metric, { attention: number; high: number }> = {
  'spec-lines': { attention: 150, high: 200 },
  'test-lines': { attention: 20, high: 35 },
  'support-lines': { attention: 200, high: 300 },
  'function-lines': { attention: 30, high: 50 },
  'spec-cases': { attention: 15, high: 25 },
}

const KEEP = ' Preserve todas as comparações.'

const GUIDANCE: Record<Metric, string> = {
  'spec-lines':
    'Divida o arquivo por comportamento ou extraia a preparação para um arquivo de apoio.' + KEEP,
  'test-lines':
    'Divida o teste por comportamento ou extraia a preparação para uma função de apoio.' + KEEP,
  'support-lines':
    'Divida o arquivo de apoio por responsabilidade ou extraia a preparação compartilhada.' + KEEP,
  'function-lines':
    'Divida a função por comportamento ou extraia a preparação em funções menores.' + KEEP,
  'spec-cases': 'Divida os casos em arquivos separados por comportamento.' + KEEP,
}

export const LINE_RULE =
  'Lines with code; blank and comment-only lines are excluded. Test and function lines count the body only, without the lines that hold just the signature or braces.'

export const LIMITATIONS = [
  'Static analysis only: no suite code is imported or executed.',
  'Comparisons count direct calls in the test body and do not follow helpers; Cypress should assertions are not counted.',
  'Support files are TypeScript and JavaScript under src/ outside the spec root.',
  'A registration without a readable case ID counts as one case, although the case inventory omits it.',
  'Thresholds are advisory and do not change the standards check result.',
]

/** A measured value above the attention threshold, before exceptions are applied. */
export interface Candidate {
  metric: Metric
  file: string
  line?: number
  /** Test IDs or the function name that an exception may select. */
  names: string[]
  value: number
}

export type SizeFinding = Omit<NonNullable<ReturnType<typeof graded>>, 'status'> & {
  status: 'open' | 'justified'
  reason?: string
  reviewer?: string
}

/** Return the finding for a value above guidance, or nothing when it is within it. */
export function graded({ metric, file, line, names, value }: Candidate) {
  const { attention, high } = THRESHOLDS[metric]
  if (value <= attention) return undefined
  const level: 'attention' | 'high' = value > high ? 'high' : 'attention'
  const [name] = names
  return {
    metric,
    level,
    status: 'open' as const,
    file,
    ...(line !== undefined && { line }),
    ...(name !== undefined && { name }),
    value,
    limit: level === 'high' ? high : attention,
    guidance: GUIDANCE[metric],
  }
}
