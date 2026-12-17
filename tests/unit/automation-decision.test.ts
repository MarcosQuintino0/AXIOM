import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { Ajv } from 'ajv'

import { taskContract } from '../../scripts/observatory/task-contract.js'
import { contractFile } from '../../scripts/observatory/validation.js'
import { planAutomation } from '../../src/modules/automation/decision/index.js'

const rule = {
  kind: 'contract',
  revision: 'v5',
  ref: 'decisions/3',
  status: 'approved',
  reviewer: 'owner',
  expected: 0,
}
const facts = {
  id: 'API-41',
  product: 'rental',
  criterion: 'C41',
  revision: 'v5',
  layer: 'backend',
  subject: 'balance',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'critical',
  sources: [rule],
}

test('derives a zero, false or empty value from a reviewed rule without needing a live response', () => {
  for (const expected of [0, false, '']) {
    const plan = planAutomation({ ...facts, sources: [{ ...rule, expected }] })
    assert.equal(plan.decision, 'automate')
    assert.equal(plan.expected, expected)
    assert.equal(plan.source, rule.ref)
  }
})

test('preserves an approved backend null and still requires an independent current rule', () => {
  const nullable = { ...rule, expected: null }
  const input = { ...facts, sources: [nullable] }
  const plan = planAutomation(input)
  assert.equal(plan.decision, 'automate')
  assert.equal(plan.expected, null)
  assert.equal(plan.source, nullable.ref)
  assert.equal(planAutomation({ ...input, observed: null }).decision, 'automate')
  assert.equal(planAutomation({ ...input, observed: 'null' }).reason, 'rule-contradicted')
  assert.equal(
    planAutomation({ ...input, sources: [{ ...nullable, kind: 'response' }] }).reason,
    'no-independent-source',
  )
  assert.equal(
    planAutomation({ ...input, sources: [{ ...nullable, reviewer: undefined }] }).reason,
    'incomplete-review',
  )
  assert.equal(
    planAutomation({ ...input, sources: [{ ...nullable, expected: undefined }] }).reason,
    'incomplete-review',
  )
  assert.equal(
    planAutomation({ ...input, sources: [nullable, { ...rule, ref: 'other' }] }).reason,
    'conflicting-expectations',
  )
  assert.throws(() => planAutomation({ ...input, layer: 'frontend' }), /scalar assertion/)
  assert.throws(
    () => planAutomation({ ...input, readback: { resource: '/items/1', initial: null } }),
    /scalar assertion/,
  )
})

function automationContract(direction: 'input' | 'output') {
  const file = new URL(
    `../../skills/qa-automatizar/contracts/${direction}.schema.json`,
    import.meta.url,
  )
  return contractFile(fileURLToPath(file))
}

function preventiveInputValidator() {
  return new Ajv({ strict: true, ownProperties: true }).compile(automationContract('input'))
}

test('the preventive skill contracts accept backend null and keep missing expectations distinct', () => {
  const ajv = new Ajv({ strict: true, ownProperties: true })
  const validateInput = ajv.compile(automationContract('input'))
  const validateOutput = ajv.compile(automationContract('output'))
  const nullable = { ...rule, expected: null, expectedOrigin: 'explicit' }
  const input = { ...facts, sources: [nullable] }
  const output = {
    id: facts.id,
    assessment: { decision: 'automate', source: rule.ref, expected: null },
    reason: 'reviewed-repeatable-effect',
    nextAction: 'Prepare the draft',
  }
  const followUp = {
    questions: { rule: 'Which field value is required?' },
    ruling: {
      kind: 'decision',
      replyToken: 'reply-token',
      ref: 'rulings/nullable',
      revision: facts.revision,
      reviewer: 'independent',
      status: 'approved',
      expected: null,
    },
  }
  assert.equal(validateInput(input), true, ajv.errorsText(validateInput.errors))
  assert.equal(validateInput({ ...input, layer: 'frontend' }), false)
  assert.equal(validateInput({ ...input, sources: [{ ...nullable, expected: undefined }] }), false)
  const withRuling = { ...facts, gaps: ['rule'], followUp }
  assert.equal(validateInput(withRuling), true, ajv.errorsText(validateInput.errors))
  assert.equal(validateInput({ ...withRuling, layer: 'frontend' }), false)
  assert.equal(validateOutput(output), true, ajv.errorsText(validateOutput.errors))
  assert.equal(
    validateOutput({ ...output, assessment: { ...output.assessment, expected: undefined } }),
    false,
  )
})

test('never turns contradictory behavior into a new oracle, even on a duplicate request', () => {
  for (const observed of [false, '0', null, 25]) {
    const result = planAutomation({ ...facts, observed, value: 'duplicate', duplicateOf: 'old' })
    assert.equal(result.decision, 'investigate')
    assert.ok(!('expected' in result))
  }
})

test('a contradictory reviewed response requires investigation even without a separate observation', () => {
  for (const [expected, captured] of [
    [1, 0],
    [true, false],
    ['x', ''],
  ] as const) {
    const sources = [
      { ...rule, expected },
      { ...rule, kind: 'snapshot', ref: 'results/snapshot', expected: captured },
      { ...rule, kind: 'response', ref: 'results/run-1', expected: captured },
    ]
    const duplicate = { value: 'duplicate', duplicateOf: 'old' }
    for (const edit of [
      {},
      { observed: expected },
      duplicate,
      { observed: expected, ...duplicate },
    ]) {
      const result = planAutomation({ ...facts, sources, ...edit })
      assert.equal(result.decision, 'investigate')
      assert.equal(result.reason, 'rule-contradicted')
      assert.ok(!('expected' in result))
      assert.ok(!('source' in result))
    }
  }
})

test('a contradictory reference without a verified execution requires clarification', () => {
  const references = [
    { kind: 'snapshot', status: 'approved' },
    { kind: 'implementation', status: 'approved' },
    { kind: 'response', status: 'draft' },
    { kind: 'response', status: 'conflict' },
  ]
  for (const reference of references) {
    const sources = [rule, { ...rule, ...reference, ref: 'results/reference', expected: 1 }]
    for (const observed of [undefined, rule.expected]) {
      const result = planAutomation({ ...facts, sources, observed })
      assert.equal(result.decision, 'clarify')
      assert.equal(result.reason, 'unverified-behavior')
      assert.ok(!('expected' in result))
      assert.ok(!('source' in result))
    }
    const duplicate = planAutomation({ ...facts, sources, value: 'duplicate', duplicateOf: 'old' })
    assert.equal(duplicate.decision, 'clarify')
    assert.equal(duplicate.reason, 'unverified-behavior')
    const contradicted = planAutomation({ ...facts, sources, observed: 1 })
    assert.equal(contradicted.decision, 'investigate')
    assert.equal(contradicted.reason, 'rule-contradicted')
  }
})

test('agreeing, obsolete and historical descriptive values leave the approved oracle in place', () => {
  for (const expected of [0, false, '']) {
    const sources = [
      { ...rule, expected },
      { ...rule, kind: 'response', ref: 'results/match', expected },
      { ...rule, kind: 'snapshot', ref: 'results/snapshot', expected },
      { ...rule, kind: 'implementation', ref: 'service.ts', expected: undefined },
      { ...rule, kind: 'response', ref: 'results/old-version', revision: 'v4', expected: 42 },
      { ...rule, kind: 'response', ref: 'results/obsolete', status: 'obsolete', expected: 42 },
    ]
    const result = planAutomation({ ...facts, sources })
    assert.equal(result.decision, 'automate')
    assert.equal(result.expected, expected)
    assert.equal(result.source, rule.ref)
  }
})

test('a captured contradiction cannot override authorization, material gaps or unresolved rules', () => {
  const response = { ...rule, kind: 'response', ref: 'results/run-1', expected: 42 }
  const cases = [
    [{ authorization: 'denied' }, 'lab-not-authorized'],
    [{ gaps: ['observation'] }, 'unresolved:observation'],
    [{ gaps: ['precondition'] }, 'unresolved:precondition'],
    [{ sources: [response] }, 'no-independent-source'],
    [{ sources: [response, { ...rule, status: 'conflict' }] }, 'conflicting-rules'],
    [{ sources: [response, { ...rule, revision: 'v4' }] }, 'revision-mismatch'],
    [
      { sources: [response, rule, { ...rule, ref: 'other', expected: 42 }] },
      'conflicting-expectations',
    ],
  ] as const
  for (const [edit, reason] of cases) {
    const result = planAutomation({ ...facts, sources: [rule, response], ...edit })
    assert.equal(result.reason, reason)
    assert.ok(!('expected' in result))
  }
})

test('requires a current independent source and agreement across all approved references', () => {
  for (const sources of [
    [],
    [{ ...rule, kind: 'response' }],
    [{ ...rule, kind: 'implementation' }],
    [{ ...rule, kind: 'snapshot' }],
    [{ ...rule, status: 'obsolete' }],
    [{ ...rule, reviewer: undefined }],
    [{ ...rule, revision: 'v4' }],
    [rule, { ...rule, kind: 'response' }],
    [rule, { ...rule, ref: 'other', expected: 1 }],
    [rule, { ...rule, status: 'conflict' }],
  ]) {
    const result = planAutomation({ ...facts, sources, observed: 0 })
    assert.equal(result.decision, 'clarify')
    assert.equal(result.expected, undefined)
  }
})

test('explicit material gaps prevent both a false oracle and an unsupported defect report', () => {
  for (const gap of ['rule', 'input', 'precondition', 'observation']) {
    const proposal = planAutomation({ ...facts, observed: 1, gaps: [gap] })
    assert.equal(proposal.decision, gap === 'observation' ? 'blocked' : 'clarify')
    assert.equal(proposal.reason, 'unresolved:' + gap)
    assert.ok(!('expected' in proposal))
  }
  assert.equal(
    planAutomation({ ...facts, gaps: ['precondition', 'observation'] }).decision,
    'blocked',
  )
  assert.equal(planAutomation({ ...facts, gaps: [], observed: 1 }).decision, 'investigate')
  assert.equal(
    planAutomation({ ...facts, gaps: ['rule'], authorization: 'denied' }).reason,
    'lab-not-authorized',
  )
  for (const gaps of [['input', 'input'], ['unclear'], null, 'rule'])
    assert.throws(() => planAutomation({ ...facts, gaps }))
})

test('an approved rule with a blank reviewer requires clarification', () => {
  for (const reviewer of ['', '   ', '\u00a0 ']) {
    const result = planAutomation({ ...facts, sources: [{ ...rule, reviewer }] })
    assert.equal(result.decision, 'clarify')
    assert.equal(result.reason, 'incomplete-review')
    assert.ok(!('expected' in result))
    assert.ok(!('source' in result))
  }
})

test('an incomplete review does not disguise an unavailable or subjective comparison', () => {
  const sources = [{ ...rule, reviewer: undefined }]
  for (const [feasibility, decision] of [
    ['unavailable', 'blocked'],
    ['uncontrolled', 'blocked'],
    ['subjective', 'manual'],
  ]) {
    assert.equal(planAutomation({ ...facts, feasibility, sources }).decision, decision)
  }
})

test('distinguishes judgment, unavailable data, authorization and cost from absent rules', () => {
  const cases = [
    [{ feasibility: 'subjective' }, 'manual'],
    [{ feasibility: 'unavailable' }, 'blocked'],
    [{ authorization: 'denied', observed: 100 }, 'blocked'],
    [{ value: 'duplicate', duplicateOf: 'existing' }, 'skip'],
    [{ value: 'one-off' }, 'skip'],
    [{ value: 'unknown' }, 'clarify'],
  ] as const
  for (const [input, expected] of cases)
    assert.equal(planAutomation({ ...facts, ...input }).decision, expected)
})

test('rejects unknown fields, ambiguous references and implicit coercion', () => {
  for (const edit of [
    { expected: 55 },
    { value: 'duplicate' },
    { value: 'duplicate', duplicateOf: facts.id },
    { layer: 'ui' },
    { id: ' ' },
    { observed: [] },
    { sources: [{ ...rule, expected: Infinity }] },
    { sources: [{ ...rule, reviewer: ' owner ' }] },
    { sources: [{ ...rule, reviewer: 1 }] },
  ])
    assert.throws(() => planAutomation({ ...facts, ...edit }))
})

test('a case cannot duplicate itself under another spelling or exceed the capture scalar bound', () => {
  assert.throws(
    () => planAutomation({ ...facts, value: 'duplicate', duplicateOf: 'api-41' }),
    /Duplicate/,
  )
  assert.throws(
    () => planAutomation({ ...facts, sources: [{ ...rule, expected: 'q'.repeat(2001) }] }),
    /scalar/,
  )
})

test('absence and a circular oracle are two different requests for clarification', () => {
  assert.equal(planAutomation({ ...facts, sources: [] }).reason, 'missing-rule-source')
  assert.equal(
    planAutomation({ ...facts, sources: [{ ...rule, kind: 'snapshot' }] }).reason,
    'no-independent-source',
  )
})

test('known lab limitations remain blockers when the setup needs clarification', () => {
  const gaps = ['precondition']
  const followUp = {
    questions: { precondition: 'Which environment can control the partner feed?' },
  }
  for (const feasibility of ['unavailable', 'uncontrolled']) {
    for (const pending of [undefined, followUp]) {
      const result = planAutomation({ ...facts, gaps, feasibility, followUp: pending })
      assert.equal(result.decision, 'blocked')
      assert.equal(result.reason, 'uncontrolled-dependency')
    }
    assert.equal(planAutomation({ ...facts, feasibility, observed: 3 }).decision, 'investigate')
  }
  assert.equal(
    planAutomation({ ...facts, gaps, feasibility: 'unknown', followUp }).decision,
    'clarify',
  )
})

test('locates an invalid decision label without echoing the supplied value', () => {
  for (const field of ['id', 'product', 'criterion', 'revision', 'subject']) {
    assert.throws(() => planAutomation({ ...facts, [field]: ' untrusted' }), {
      message: 'Expected an exact single-line label for ' + field,
    })
  }
})

test('identifies a malformed source label by position and handles invalid entity subjects', () => {
  const sources = [rule, { ...rule, ref: ' invalid' }]
  assert.throws(() => planAutomation({ ...facts, sources }), {
    message: 'Expected an exact single-line label for sources[1].ref',
  })
  const entity = { field: 'orderId', value: 1 }
  assert.throws(() => planAutomation({ ...facts, subject: '', entity }), {
    message: 'Expected an exact single-line label for subject',
  })
})

test('distinguishes the reply, ruling and measurement paths for invalid follow-up labels', () => {
  const validate = preventiveInputValidator()
  const reply = { requestToken: 'request', status: 'approved', answers: {}, ref: ' invalid' }
  const ruling = { replyToken: 'reply', kind: 'contract', status: 'approved', ref: ' invalid' }
  const measurement = { requestToken: 'request', ref: ' invalid', revision: 'v5', observed: 0 }
  for (const [branch, value] of Object.entries({ reply, ruling, measurement })) {
    const followUp = { questions: {}, [branch]: value }
    const input = { ...facts, followUp }
    assert.equal(validate(input), false, branch)
    assert.throws(() => planAutomation(input), {
      message: 'Expected an exact single-line label for followUp.' + branch + '.ref',
    })
  }
})

test('applies preventive label rules before selecting the matching response alternative', () => {
  const select = taskContract(automationContract('input'), automationContract('output'))
  assert.equal(select(facts, 'valid-preventive').title, 'preventive')
  assert.throws(() => select({ ...facts, product: ' rental' }, 'invalid-preventive'), {
    message: /^Invalid case input: invalid-preventive /,
  })
  const regression = {
    finding: ' ' + 'a'.repeat(240),
    review: 'confirmed',
    retest: 'fixed',
    baselineFailure: 'The previous test reached the central assertion.',
    candidatePassed: true,
    centralAssertionReached: true,
  }
  assert.equal(select(regression, 'valid-regression').title, 'regression')
})

test('rejects malformed preventive labels in the schema and in the decision', () => {
  const validate = preventiveInputValidator()
  const labels = [
    ...['id', 'product', 'criterion', 'revision', 'subject'].map(
      (field) => [field, (label: string) => ({ ...facts, [field]: label })] as const,
    ),
    ['duplicateOf', (label: string) => ({ ...facts, value: 'duplicate', duplicateOf: label })],
    ['sources[1].ref', (label: string) => ({ ...facts, sources: [rule, { ...rule, ref: label }] })],
    [
      'sources[1].revision',
      (label: string) => ({ ...facts, sources: [rule, { ...rule, revision: label }] }),
    ],
  ] as const
  for (const [field, withLabel] of labels) {
    for (const label of [
      '',
      ' rental',
      'rental ',
      '\u00A0rental',
      'rental\u00A0',
      'a\rb',
      'a\nb',
      'a\tb',
      'a\n',
      '\u00E9'.repeat(241),
    ]) {
      const input = withLabel(label)
      assert.equal(validate(input), false, field)
      assert.throws(() => planAutomation(input), {
        message: 'Expected an exact single-line label for ' + field,
      })
    }
    for (const label of ['R', 'two  words', '\u00E9'.repeat(240), '\u{1F680}'.repeat(120)]) {
      const input = withLabel(label)
      assert.equal(validate(input), true, field)
      assert.doesNotThrow(() => planAutomation(input), field)
    }
  }
})

test('keeps the decision limit in UTF-16 units when schema length counts code points', () => {
  const validate = preventiveInputValidator()
  const product = '\u{1F680}'.repeat(120) + 'a'
  assert.equal(validate({ ...facts, product }), true)
  assert.throws(() => planAutomation({ ...facts, product }), {
    message: 'Expected an exact single-line label for product',
  })
})

test('keeps an omitted or blank reviewer incomplete and rejects malformed reviewer labels', () => {
  const validate = preventiveInputValidator()
  const withoutReviewer = { ...rule, reviewer: undefined }
  for (const source of [
    withoutReviewer,
    { ...rule, reviewer: '' },
    { ...rule, reviewer: ' \u00A0' },
  ]) {
    const input = { ...facts, sources: [source] }
    assert.equal(validate(input), true)
    assert.equal(planAutomation(input).reason, 'incomplete-review')
  }
  for (const reviewer of [' owner', 'owner ', ' \t ', '\n', ' '.repeat(241)]) {
    const input = { ...facts, sources: [{ ...rule, reviewer }] }
    assert.equal(validate(input), false)
    assert.throws(() => planAutomation(input), {
      message: 'Expected an exact single-line label for sources[0].reviewer',
    })
  }
})

test('identifies an invalid source status among valid sources without echoing input', () => {
  const sources = [rule, { ...rule, ref: 'decisions/4', status: 'private value' }, rule]
  assert.throws(() => planAutomation({ ...facts, sources }), {
    message: 'Expected one of approved, conflict, draft, obsolete for sources[1].status',
  })
})

test('identifies invalid choices in the request, nested records and indexed gaps', () => {
  const invalid = 'private value'
  const reply = { requestToken: 'request', status: invalid, answers: {}, ref: 'valid-ref' }
  const ruling = { replyToken: 'reply', kind: 'contract', status: invalid, ref: 'valid-ref' }
  const cases = [
    ['layer', { layer: invalid }],
    ['authorization', { authorization: invalid }],
    ['feasibility', { feasibility: invalid }],
    ['value', { value: invalid }],
    ['gaps[1]', { gaps: ['rule', invalid] }],
    ['sources[1].kind', { sources: [rule, { ...rule, kind: invalid }] }],
    ['sources[1].expectedOrigin', { sources: [rule, { ...rule, expectedOrigin: invalid }] }],
    [
      'readback.initialFrom',
      { readback: { resource: '/items/1', initialFrom: invalid }, gaps: ['precondition'] },
    ],
    ['followUp.reply.status', { followUp: { questions: {}, reply } }],
    ['followUp.ruling.status', { followUp: { questions: {}, ruling } }],
    [
      'followUp.ruling.kind',
      { followUp: { questions: {}, ruling: { ...ruling, kind: invalid, status: 'approved' } } },
    ],
  ] as const
  for (const [field, edit] of cases) {
    assert.throws(
      () => planAutomation({ ...facts, ...edit }),
      (error: unknown) => {
        assert.ok(error instanceof Error)
        assert.match(error.message, /^Expected one of /)
        assert.ok(error.message.endsWith(' for ' + field), error.message)
        assert.ok(!error.message.includes(invalid), error.message)
        return true
      },
    )
  }
})
