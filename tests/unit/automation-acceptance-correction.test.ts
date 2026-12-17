import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { checkAcceptance } from '../../src/modules/automation/project/acceptance.js'

type Scalar = string | number | boolean

const scenarioToken = 'scenario1-' + 'c'.repeat(64)
const original = {
  schema: 1,
  scenarioToken,
  source: 'docs/quotes.md#shipping',
  revision: '5',
  reviewer: 'Business Owner',
  expected: 17,
}

const invalid = { decision: 'blocked', reason: 'invalid-acceptance' }
const disagrees = { decision: 'clarify', reason: 'acceptance-disagrees' }

function hash(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function jsonBytes(value: unknown) {
  return Buffer.from(JSON.stringify(value, null, 2).replaceAll('\n', '\r\n') + '\r\n')
}

function fixture(context: TestContext, expected: Scalar = 5, previouslyAccepted: Scalar = 17) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'qa-acceptance-correction-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const project = join(base, 'qa-project')
  const directory = join(project, 'docs', 'acceptance')
  const acceptance = join(directory, scenarioToken + '.json')
  const sidecar = join(directory, scenarioToken + '.correction.json')
  mkdirSync(directory, { recursive: true })
  const originalBytes = jsonBytes({ ...original, expected: previouslyAccepted })
  writeFileSync(acceptance, originalBytes)

  const makeApproval = (expectedOrigin: 'derived' | 'explicit', additional = false) => {
    const approval = planAutomation({
      id: 'QUOTE-05',
      product: 'demo-store',
      layer: 'backend',
      subject: 'shipping.cost',
      criterion: 'QUOTE-RULE',
      revision: original.revision,
      value: 'recurring',
      authorization: 'lab',
      feasibility: 'repeatable',
      sources: [
        {
          kind: 'contract',
          ref: original.source,
          revision: original.revision,
          status: 'approved',
          reviewer: 'contract-reviewer',
          expected,
          expectedOrigin,
        },
        ...(additional
          ? [
              {
                kind: 'contract',
                ref: 'docs/estimates.md',
                revision: original.revision,
                status: 'approved',
                reviewer: 'estimate-reviewer',
                expected,
                expectedOrigin: 'derived',
              },
            ]
          : []),
      ],
    })
    assert.equal(approval.decision, 'automate')
    return approval
  }

  const sidecarRecord = {
    schema: 1,
    scenarioToken,
    acceptanceHash: hash(originalBytes),
    source: original.source,
    revision: original.revision,
    independent: {
      reviewer: 'Independent Owner',
      expected,
      rationale: 'Applied the source formula to the synthetic shipping input.',
    },
    correction: {
      reviewer: '  BUSINESS owner  ',
      expected,
      rationale: 'Corrected the rate used in the original example.',
    },
  }

  return {
    base,
    directory,
    acceptance,
    originalBytes,
    sidecar,
    sidecarRecord,
    check: (expectedOrigin: 'derived' | 'explicit' = 'derived', additional = false) =>
      checkAcceptance(project, scenarioToken, makeApproval(expectedOrigin, additional)),
  }
}

test('rechecks a derived disagreement and binds both byte-exact hashes', async (context) => {
  for (const [expected, previouslyAccepted] of [
    [0, '0'],
    [false, true],
    ['Grátis', 17],
  ] as const) {
    await context.test(String(expected), (t) => {
      const { directory, acceptance, originalBytes, sidecar, sidecarRecord, check } = fixture(
        t,
        expected,
        previouslyAccepted,
      )
      assert.deepEqual(check(), disagrees)

      const correctionBytes = jsonBytes(sidecarRecord)
      writeFileSync(sidecar, correctionBytes)
      const result = check()

      assert.partialDeepStrictEqual(result, {
        decision: 'automate',
        acceptanceHash: hash(originalBytes),
        correctionHash: hash(correctionBytes),
      })
      assert.deepEqual(Object.keys(result).sort(), [
        'acceptanceHash',
        'correctionHash',
        'decision',
        'reason',
      ])
      assert.deepEqual(readFileSync(acceptance), originalBytes)
      assert.deepEqual(readFileSync(sidecar), correctionBytes)
      assert.equal(readdirSync(directory).length, 2)
    })
  }
})

test('rejects a correction for an explicit expectation or an already matching acceptance', (context) => {
  const { acceptance, sidecar, sidecarRecord, check } = fixture(context)
  writeFileSync(sidecar, jsonBytes(sidecarRecord))
  assert.deepEqual(check('explicit'), invalid)
  assert.deepEqual(check('explicit', true), invalid)

  const matchingBytes = jsonBytes({ ...original, expected: 5 })
  writeFileSync(acceptance, matchingBytes)
  writeFileSync(sidecar, jsonBytes({ ...sidecarRecord, acceptanceHash: hash(matchingBytes) }))
  assert.deepEqual(check(), invalid)
})

test('a correction requires a valid original acceptance at the declared path', (context) => {
  const { acceptance, sidecar, sidecarRecord, check } = fixture(context)
  rmSync(acceptance)
  writeFileSync(sidecar, jsonBytes(sidecarRecord))
  assert.deepEqual(check(), invalid)

  const invalidOriginal = jsonBytes({ ...original, reviewer: undefined })
  writeFileSync(acceptance, invalidOriginal)
  writeFileSync(sidecar, jsonBytes({ ...sidecarRecord, acceptanceHash: hash(invalidOriginal) }))
  assert.deepEqual(check(), invalid)
})

test('requires two complete reviews with distinct roles and the original reviewer correcting', async (context) => {
  const { sidecar, sidecarRecord, check } = fixture(context)
  const { independent, correction } = sidecarRecord
  const cases = [
    ['missing independent review', { independent: undefined }],
    ['missing original correction', { correction: undefined }],
    [
      'same reviewer with case and whitespace changes',
      { independent: { ...independent, reviewer: '  bUSINESS OWNER\t' } },
    ],
    [
      'correction by the independent reviewer',
      { correction: { ...correction, reviewer: independent.reviewer } },
    ],
    [
      'correction by an unrelated reviewer',
      { correction: { ...correction, reviewer: 'Another Owner' } },
    ],
    ['empty independent rationale', { independent: { ...independent, rationale: ' \t\n' } }],
    ['missing correction rationale', { correction: { ...correction, rationale: undefined } }],
    ['nontext correction rationale', { correction: { ...correction, rationale: 123 } }],
    ['missing reviewed expectation', { independent: { ...independent, expected: undefined } }],
    ['nonscalar corrected expectation', { correction: { ...correction, expected: [5] } }],
    ['extra independent field', { independent: { ...independent, approved: true } }],
    ['extra correction field', { correction: { ...correction, approved: true } }],
  ] as const
  for (const [name, patch] of cases) {
    await context.test(name, () => {
      writeFileSync(sidecar, jsonBytes({ ...sidecarRecord, ...patch }))
      assert.deepEqual(check(), invalid)
    })
  }
})

test('keeps typed disagreement open even when two reviewers agree with each other', async (context) => {
  const { sidecar, sidecarRecord, check } = fixture(context)
  for (const [independent, correction] of [
    [5, '5'],
    ['5', 5],
    [17, 17],
    [5, 17],
    [17, 5],
  ]) {
    await context.test(JSON.stringify([independent, correction]), () => {
      writeFileSync(
        sidecar,
        jsonBytes({
          ...sidecarRecord,
          independent: { ...sidecarRecord.independent, expected: independent },
          correction: { ...sidecarRecord.correction, expected: correction },
        }),
      )
      assert.deepEqual(check(), disagrees)
    })
  }
})

test('rejects extra fields and scope mismatches, including byte-only changes to the original', async (context) => {
  const { acceptance, sidecar, sidecarRecord, check } = fixture(context)
  const cases = [
    ['schema', { schema: '1' }],
    ['scenario', { scenarioToken: 'scenario1-' + 'd'.repeat(64) }],
    ['source', { source: original.source.toUpperCase() }],
    ['revision', { revision: '6' }],
    ['digest', { acceptanceHash: '0'.repeat(64) }],
    ['extra field', { status: 'approved' }],
  ] as const
  for (const [name, patch] of cases) {
    await context.test(name, () => {
      writeFileSync(sidecar, jsonBytes({ ...sidecarRecord, ...patch }))
      assert.deepEqual(check(), invalid)
    })
  }

  writeFileSync(sidecar, jsonBytes(sidecarRecord))
  writeFileSync(acceptance, JSON.stringify(original))
  assert.deepEqual(check(), invalid)
})

test('rejects negative zero in a correction before comparing it with zero', (context) => {
  const { sidecar, sidecarRecord, check } = fixture(context, 0)
  writeFileSync(sidecar, JSON.stringify(sidecarRecord).replace('"expected":0', '"expected":-0'))
  assert.deepEqual(check(), invalid)
})

test('requires strict JSON and a bounded regular correction file', async (context) => {
  const { base, sidecar, sidecarRecord, check } = fixture(context)
  const valid = JSON.stringify(sidecarRecord)
  const ambiguous = valid.replace('"expected":5', '"ex\\u0070ected":99,"expected":5')
  const nonFinite = valid.replace('"expected":5', '"expected":1e309')
  const badUtf8 = Buffer.from(valid.replace('Independent Owner', 'Independent ÿOwner'), 'latin1')
  for (const [name, bytes] of [
    ['empty bytes', ''],
    ['incomplete JSON', '{'],
    ['duplicate nested field', ambiguous],
    ['nonfinite expectation', nonFinite],
    ['invalid UTF-8', badUtf8],
  ] as const) {
    await context.test(name, () => {
      writeFileSync(sidecar, bytes)
      assert.deepEqual(check(), invalid)
    })
  }

  await context.test('oversized file', () => {
    writeFileSync(sidecar, valid)
    truncateSync(sidecar, 16 * 1024 * 1024 + 1)
    assert.deepEqual(check(), invalid)
  })
  await context.test('hard-linked file', () => {
    rmSync(sidecar)
    const copy = join(base, 'other.json')
    writeFileSync(copy, valid)
    linkSync(copy, sidecar)
    assert.deepEqual(check(), invalid)
  })
  await context.test('directory in place of file', () => {
    rmSync(sidecar)
    mkdirSync(sidecar)
    assert.deepEqual(check(), invalid)
  })
})
