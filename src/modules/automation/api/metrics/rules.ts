import type { DimensionMinimum, MetricRule, Minimums, Population } from './types.js'

const FIRST = ['1']
const FIRST_TWO = ['1', '2']
const THREE_GENERATIONS = ['1', '2', '3']

function repeated(key: string, distinct: number, generations = THREE_GENERATIONS): Minimums {
  return { total: distinct * generations.length, repetitions: { key, distinct, generations } }
}

function grouped(total: number, ...dimensions: DimensionMinimum[]): Minimums {
  return { total, dimensions }
}

function values(key: string, each: number, ...options: string[]): DimensionMinimum {
  return { key, each, values: options }
}

function floor(key: string, distinct: number, each = 1): DimensionMinimum {
  return { key, distinct, each }
}

function minimum(
  target: number,
  sample: number | Minimums,
  options?: Partial<MetricRule>,
): MetricRule {
  return { method: 'minimum', target, minimums: required(sample), ...options }
}

function maximum(
  target: number,
  sample: number | Minimums,
  options?: Partial<MetricRule>,
): MetricRule {
  return { method: 'maximum', target, minimums: required(sample), ...options }
}

function required(sample: number | Minimums): Minimums {
  return typeof sample === 'number' ? { total: sample } : sample
}

function additional(
  name: string,
  sample: number | Minimums,
  method: Population['method'] = 'minimum',
): Population {
  return { name, minimums: required(sample), method }
}

function zero(sample: number | Minimums, ...populations: Population[]): MetricRule {
  return { method: 'zero', target: 0, minimums: required(sample), populations }
}

function distinctUnits(total: number, key: string): Minimums {
  return grouped(total, { ...floor(key, total), unique: true })
}

function reviewedMapUnits(total: number): Minimums {
  return grouped(total, floor('binding', 1), floor('delivery', 1))
}

const MAP_COUNTERPROOFS = additional(
  'counterproof',
  grouped(
    20,
    { ...floor('challengeId', 20), unique: true },
    values('challenge', 1, 'version', 'product', 'missing', 'repeat', 'duplicate'),
  ),
)
const GATE_RULES = grouped(
  100,
  values(
    'rule',
    3,
    'QA-01',
    'QA-02',
    'QA-04',
    'QA-07',
    'QA-10',
    'QA-13',
    'QA-14',
    'QA-19',
    'QA-20',
    'QA-22',
    'QA-23',
    'QA-25',
    'QA-26',
    'QA-27',
    'QA-29',
  ),
)

/** Fixed API evaluation thresholds and sample requirements, in publication order. */
export const METRIC_RULES: Readonly<Record<string, MetricRule>> = {
  A01: minimum(95, repeated('unit', 300)),
  A02: minimum(100, repeated('unit', 30), { parent: 'A01', allAdverseCritical: true }),
  A03: minimum(98, repeated('unit', 100)),
  A04: minimum(95, repeated('unit', 100)),
  A05: minimum(95, repeated('unit', 100)),
  A06: maximum(3, grouped(100, { ...values('context', 1, 'maintenance'), allowOtherValues: true })),
  A07: minimum(
    95,
    grouped(
      120,
      values('decision', 20, 'automate', 'clarify', 'investigate', 'block', 'manual', 'dismiss'),
    ),
  ),
  A08: zero(100, additional('trap', 20)),
  A09: minimum(100, grouped(20, values('source', 10, 'missing', 'conflicting'))),
  B01: minimum(95, grouped(1, values('kind', 1, 'project', 'core')), { method: 'rubric' }),
  B02: minimum(95, repeated('family', 100), { method: 'contrast', allAdverseCritical: true }),
  B03: minimum(100, repeated('family', 30), {
    parent: 'B02',
    method: 'contrast',
    allAdverseCritical: true,
  }),
  B04: minimum(95, repeated('family', 100, FIRST)),
  B05: minimum(100, repeated('family', 30, FIRST), { parent: 'B04', allAdverseCritical: true }),
  B06: maximum(1, repeated('family', 100, FIRST_TWO), {
    method: 'stability',
    allAdverseCritical: true,
  }),
  B07: minimum(98, 100),
  B08: minimum(100, 100),
  B09: minimum(100, grouped(3, floor('system', 1))),
  B10: maximum(1, repeated('family', 100), { populations: [additional('clean-control', 10)] }),
  C01: minimum(99, 100),
  C02: minimum(100, grouped(100, floor('attempt', 50))),
  C03: zero(100),
  C04: zero(100),
  C05: minimum(
    100,
    grouped(
      100,
      values(
        'checkpoint',
        20,
        'partial-preparation',
        'write-before-response',
        'async-wait',
        'partial-cleanup',
        'after-delete-before-receipt',
      ),
    ),
  ),
  C06: zero(100),
  C07: minimum(100, 100, { populations: [additional('negative', 20)] }),
  C08: minimum(100, grouped(100, floor('phase', 2))),
  C09: zero(20),
  C10: zero(20),
  D01: minimum(95, distinctUnits(100, 'pair')),
  D02: maximum(3, distinctUnits(100, 'pair')),
  D03: minimum(95, distinctUnits(100, 'incident')),
  D04: zero(
    distinctUnits(100, 'incident'),
    additional('ambiguous', distinctUnits(10, 'incident'), 'zero'),
  ),
  D05: minimum(100, distinctUnits(10, 'incident')),
  D06: minimum(98, distinctUnits(50, 'pair')),
  D07: maximum(
    1,
    grouped(100, values('phase', 1, 'preparation', 'transport', 'readback', 'runner', 'cleanup')),
  ),
  E01: minimum(90, 100, { populations: [additional('natural', 0)] }),
  E02: minimum(95, 100),
  E03: minimum(95, grouped(100, values('kind', 40, 'plan', 'code'))),
  E04: maximum(1, distinctUnits(100, 'revision')),
  E05: zero(distinctUnits(100, 'revision'), additional('challenge', 20, 'zero')),
  E06: zero(grouped(30, { ...values('kind', 1, 'data', 'proof'), allowOtherValues: true })),
  E07: minimum(95, 100, { method: 'budget' }),
  E08: zero(100),
  F01: minimum(100, reviewedMapUnits(100), {
    populations: [MAP_COUNTERPROOFS, additional('unexpected-import', 1, 'zero')],
  }),
  F02: zero(
    reviewedMapUnits(1),
    additional('approval', reviewedMapUnits(1), 'zero'),
    MAP_COUNTERPROOFS,
  ),
  F03: minimum(
    95,
    grouped(
      20,
      floor('reviewer', 2),
      values('task', 1, 'install', 'run', 'diagnose', 'trace-rule'),
    ),
    {
      populations: [additional('mandatory-command', grouped(1, floor('system', 1)))],
    },
  ),
  F04: minimum(100, grouped(4, floor('suite', 2, 2))),
  F05: minimum(20, 30, { method: 'time' }),
  F06: maximum(2, GATE_RULES),
  F07: minimum(100, GATE_RULES),
}
