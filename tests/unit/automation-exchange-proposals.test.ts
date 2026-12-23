import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { preview } from '../../src/context/knowledge/onboarding.js'
import { buildMaterial } from '../../src/modules/automation/maintenance/exchange/material.js'
import type {
  CriterionState,
  ExchangeContext,
  PreviousRecord,
  Proposal,
} from '../../src/modules/automation/maintenance/exchange/model.js'
import { buildProposals } from '../../src/modules/automation/maintenance/exchange/proposals.js'
import { parseTag } from '../../src/modules/automation/maintenance/exchange/tag.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  CASE,
  type CaseRun,
  catalog,
  match,
  mismatch,
  OPERATION,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-01-OUTRO'
const TWO_CASES = rule({
  cases: [
    { id: CASE, spec: SPEC },
    { id: OTHER, spec: SPEC },
  ],
})
const SPEC_TWO = `// Escopo: cancelamento de reservas
// Limite: laboratório local
// Regra: RES-01
import { test } from '@playwright/test'

test.describe('Cancelamento', () => {
  test('Primeiro [${CASE}]', async () => {})
  test('Segundo [${OTHER}]', async () => {})
})
`

interface Setup {
  rules?: object[]
  items?: object[]
  cases?: CaseRun[]
  state?: CriterionState
  testRevision?: string
  extra?: (space: ReturnType<typeof workspace>) => object
}

async function setup(t: TestContext, options: Setup = {}): Promise<ExchangeContext> {
  const { rules, items, cases = [{ readings: [match()] }], state = 'linked' } = options
  const space = workspace(t)
  if (rules) space.save('suite/docs/regras.json', catalog(rules))
  if (items) space.save('suite/docs/requisitos.json', requirements(items))
  // The fixture rewrites its own run `atual` on every request, so these runs use other names.
  const { testRevision } = options
  const batch = capture(cases, { ...(testRevision !== undefined && { testRevision }) })
  const evidence = [space.saveRun('exec', batch)]
  space.request({ evidence, current: 'exec', ...options.extra?.(space) })
  const maintenance = await loadMaintenance(space.root, 'qa/manutencao.json')
  const run = maintenance.current
  assert.ok(run)
  const request = {
    maintenance: 'qa/manutencao.json',
    scope: 'scope.json',
    catalog: 'catalog.json',
    delivery: 'v1',
    source: 'automacao-reservas',
    responsible: 'qa-reservas',
    reviewer: 'revisor',
    links: [],
  }
  const view = {
    organization: 'lab',
    product: 'reservas',
    version: '2',
    asOf: '2026-12-23',
    revision: 0,
    items: [],
    conflicts: [],
    gaps: [],
    excluded: [],
  }
  const criteria = new Map([['RES-01', { rule: 'RES-01', revision: '3', state, record: null }]])
  return { request, maintenance, run, view, revoked: [], criteria }
}

const reasons = (pending: { requirement: string; reason: string }[]) =>
  pending.map((item) => item.requirement + ' ' + item.reason)

const previousOf = ({ tag }: Proposal, stale = false): PreviousRecord => ({
  tag,
  record: 'kb:1',
  digest: 'd'.repeat(64),
  source: 'automacao-reservas.x.test',
  stale,
})

async function one(t: TestContext, options: Setup = {}) {
  const context = await setup(t, options)
  const { proposals, pending } = buildProposals(context, [])
  const [proposal] = proposals
  assert.ok(proposal, JSON.stringify(pending))
  return { context, proposals, pending, proposal }
}

test('a proven requirement becomes a test control with a traceable line', async (t) => {
  const { proposal, proposals, pending } = await one(t)
  assert.equal(proposals.length, 1)
  assert.deepEqual(pending, [])
  assert.deepEqual([proposal.tag.kind, proposal.tag.nature], ['test', 'control'])
  assert.equal(proposal.state, 'new')
  assert.equal(proposal.responsible, 'qa-reservas')
  assert.deepEqual(parseTag(proposal.text), proposal.tag)
  for (const part of ['Teste automatizado', 'RES-01 revisão 3', OPERATION, CASE, 'suite-1'])
    assert.ok(proposal.text.includes(part), part)
  assert.ok(proposal.text.endsWith('Observação da automação, não é regra aprovada.'))
  assert.equal(proposal.text.includes('\n'), false)
  assert.deepEqual(proposal.references, [
    {
      evidence: 'exec',
      delivery: 'v1',
      testRevision: 'suite-1',
      requirement: 'RES-01-A',
      case: CASE,
      attempts: 1,
    },
  ])
  assert.match(proposal.nextStep, /sincronizar o teste/)
})

test('expected, observed and entity values never reach the output', async (t) => {
  const entity = {
    alias: 'reserva',
    field: 'id',
    actual: 'SENTINEL-ID',
    expected: 'SENTINEL-ID',
  }
  const reading = { ...mismatch('SENTINEL-ACTUAL'), expected: 'SENTINEL-EXPECTED', entity }
  const result = await one(t, {
    items: [requirement({ expected: 'SENTINEL-EXPECTED' })],
    cases: [{ readings: [reading] }],
  })
  const { proposal, context } = result
  assert.deepEqual([proposal.tag.kind, proposal.tag.nature], ['evidence', 'divergence'])
  assert.ok(proposal.text.includes('Divergência observada'))
  assert.match(proposal.nextStep, /parecer independente/)
  const output = JSON.stringify([result.proposals, buildMaterial(context, result.proposals)])
  assert.equal(output.includes('SENTINEL'), false)
})

for (const state of ['changed', 'unavailable', 'conflict'] as const)
  test(`a ${state} criterion withholds the proposal`, async (t) => {
    const context = await setup(t, { state })
    const { proposals, pending } = buildProposals(context, [])
    assert.deepEqual(proposals, [])
    assert.deepEqual(reasons(pending), ['RES-01-A criterion-' + state])
    assert.notEqual(pending[0]?.nextStep, '')
  })

test('a rule without a criterion view is treated as unavailable', async (t) => {
  const context = await setup(t)
  const { pending } = buildProposals({ ...context, criteria: new Map() }, [])
  assert.deepEqual(reasons(pending), ['RES-01-A criterion-unavailable'])
})

for (const state of ['unlinked', 'not-a-rule'] as const)
  test(`a ${state} criterion asks for an approved rule`, async (t) => {
    const { proposal } = await one(t, { state })
    assert.equal(proposal.criterion, state)
    assert.match(proposal.nextStep, /regra aprovada/)
  })

const withheld: [string, Setup][] = [
  ['stale-requirement', { items: [requirement({ revision: '2' })] }],
  ['criterion-open-question', { rules: [rule({ pending: 'Vale para reserva vencida?' })] }],
  ['case-outside-rule', { items: [requirement({ case: OTHER })] }],
  ['case-not-located', { rules: [TWO_CASES], items: [requirement({ case: OTHER })] }],
  [
    'comparison-not-found',
    {
      cases: [
        {
          readings: [
            match({ subject: { stage: 'persistence', target: 'reserva', field: 'total' } }),
          ],
        },
      ],
    },
  ],
  ['case-not-planned', { cases: [{ caseId: OTHER, readings: [match()] }] }],
]
for (const [reason, options] of withheld)
  test(`a requirement is pending with ${reason}`, async (t) => {
    const { proposals, pending } = buildProposals(await setup(t, options), [])
    assert.deepEqual(proposals, [])
    assert.deepEqual(reasons(pending), ['RES-01-A ' + reason])
    assert.equal(pending[0]?.responsible, 'qa-reservas')
  })

test('evidence of another revision gives no proposal', async (t) => {
  const context = await setup(t)
  const run = { ...context.run, freshness: 'other-revision' as const }
  const { proposals, pending } = buildProposals({ ...context, run }, [])
  assert.deepEqual(proposals, [])
  assert.deepEqual(reasons(pending), ['RES-01-A evidence-of-other-revision'])
})

const leaky = [
  'Total SENTINEL 150,00 no estado cancelada',
  'Contato SENTINEL@exemplo.test',
  '@claim SENTINEL = 1',
]
for (const description of leaky)
  test(`the rule description is never exported: ${description.split(' ')[0]}`, async (t) => {
    const result = await one(t, { rules: [rule({ description })] })
    assert.deepEqual(result.pending, [])
    assert.ok(result.proposal.text.includes('RES-01 revisão 3. Operação '))
    const material = buildMaterial(result.context, result.proposals)
    assert.equal(material.status, 'preview-required')
    assert.equal(JSON.stringify([result.proposals, material]).includes('SENTINEL'), false)
  })

const unsafeLabels = [
  'Contato pessoa@exemplo.test',
  'Documento 123.456.789-09',
  'Empresa 12.345.678/0001-95',
  'Numero 4111 1111 1111 1111',
  'Cabecalho Bearer abcdefgh12345678',
]
for (const condition of unsafeLabels)
  test(`an unsafe label is withheld: ${condition.split(' ')[0]}`, async (t) => {
    const context = await setup(t, { items: [requirement({ condition })] })
    const { proposals, pending } = buildProposals(context, [])
    assert.deepEqual(proposals, [])
    assert.deepEqual(reasons(pending), ['RES-01-A unsafe-text'])
  })

test('a line over the limit is withheld', async (t) => {
  const context = await setup(t)
  const [first] = context.maintenance.requirements.requirements
  assert.ok(first)
  // The parser caps each label below the line limit, so the oversized one is set after loading.
  first.condition = 'palavra '.repeat(600)
  const { proposals, pending } = buildProposals(context, [])
  assert.deepEqual(proposals, [])
  assert.deepEqual(reasons(pending), ['RES-01-A text-too-long'])
})

test('hashes, identifiers and long alphanumeric words are not personal numbers', async (t) => {
  const condition =
    'Lote 00000000-0000-4000-8000-000000000001 ' +
    '1234567890123456789012345678901234567890 build12345678901 de 2026-12-23'
  const { proposal } = await one(t, { items: [requirement({ condition })] })
  assert.ok(proposal.text.includes('build12345678901'))
})

test('an operation without an inventory entry keeps only its ID', async (t) => {
  const context = await setup(t)
  context.maintenance.requirements.operations = []
  const [proposal] = buildProposals(context, []).proposals
  assert.ok(proposal?.text.includes('Operação cancelar; condição'))
})

const paired: Setup = {
  rules: [TWO_CASES],
  items: [requirement(), requirement({ id: 'RES-01-B', case: OTHER })],
  cases: [{ readings: [match()] }, { caseId: OTHER, readings: [match()] }],
  extra: (space) => {
    space.save('suite/' + SPEC, SPEC_TWO)
    return {}
  },
}

test('equal proposals merge and do not depend on the requirement order', async (t) => {
  const forward = await one(t, paired)
  assert.equal(forward.proposals.length, 1)
  assert.deepEqual(forward.proposal.requirements, ['RES-01-A', 'RES-01-B'])
  assert.ok(forward.proposal.text.includes(`casos ${CASE}, ${OTHER};`))
  const reversed = await one(t, { ...paired, items: [...(paired.items ?? [])].reverse() })
  assert.deepEqual(reversed.proposals, forward.proposals)
})

test('proven and failed requirements of one effect are contradictory', async (t) => {
  const context = await setup(t, {
    ...paired,
    cases: [{ readings: [match()] }, { caseId: OTHER, readings: [mismatch()] }],
  })
  const { proposals, pending } = buildProposals(context, [])
  assert.deepEqual(proposals, [])
  assert.deepEqual(reasons(pending), [
    'RES-01-A contradictory-evidence',
    'RES-01-B contradictory-evidence',
  ])
})

test('different expectations of one effect are contradictory', async (t) => {
  const context = await setup(t, {
    ...paired,
    items: [requirement(), requirement({ id: 'RES-01-B', case: OTHER, expected: 'paga' })],
    cases: [{ readings: [match()] }, { caseId: OTHER, readings: [match({ expected: 'paga' })] }],
  })
  const { proposals, pending } = buildProposals(context, [])
  assert.deepEqual(proposals, [])
  assert.equal(pending.length, 2)
})

function trials(defective: CaseRun['readings'], control: boolean): Setup {
  return {
    extra: (space) => {
      const run = (id: string, delivery: string, readings: CaseRun['readings']) =>
        space.saveRun(id, capture([{ readings }], { delivery, run: id }))
      const evidence = [
        run('exec', 'v1', [match()]),
        run('defeito', 'v0', defective),
        run('controle', 'v2', [match()]),
      ]
      const trial = { requirement: 'RES-01-A', correct: 'exec', defective: 'defeito' }
      return { evidence, trials: [control ? { ...trial, control: 'controle' } : trial] }
    },
  }
}

test('a demonstrated trial adds a detection record', async (t) => {
  const { proposals, pending } = await one(t, trials([mismatch()], true))
  assert.deepEqual(pending, [])
  assert.deepEqual(proposals.map(({ tag }) => tag.kind + ':' + tag.nature).sort(), [
    'evidence:control',
    'test:control',
  ])
  const found = proposals.find(({ tag }) => tag.kind === 'evidence')
  assert.ok(found)
  assert.ok(found.text.includes('Detecção demonstrada'))
  assert.match(found.nextStep, /detecção/)
})

const inconclusive: [string, Setup][] = [
  ['trial-control-not-informed', trials([mismatch()], false)],
  ['trial-defective-passed', trials([match()], true)],
]
for (const [reason, options] of inconclusive)
  test(`an inconclusive trial stays visible as ${reason}`, async (t) => {
    const { proposals, pending } = await one(t, options)
    assert.deepEqual(
      proposals.map(({ tag }) => tag.kind),
      ['test'],
    )
    assert.deepEqual(reasons(pending), ['RES-01-A ' + reason])
  })

test('earlier records mark a proposal as known or changed', async (t) => {
  const { context, proposal } = await one(t)
  const state = (previous: PreviousRecord[]) =>
    buildProposals(context, previous).proposals[0]?.state
  assert.equal(state([previousOf(proposal)]), 'known')
  assert.equal(state([previousOf(proposal, true)]), 'new')
  const divergence = previousOf(proposal)
  divergence.tag = { ...proposal.tag, kind: 'evidence', nature: 'divergence' }
  assert.equal(state([divergence]), 'changed')
  const detection = previousOf(proposal)
  detection.tag = { ...proposal.tag, kind: 'evidence' }
  assert.equal(state([detection]), 'new')
  const older = previousOf(proposal)
  older.tag = { ...divergence.tag, revision: '00000000' }
  assert.equal(state([older]), 'new')
  const [known] = buildProposals(context, [previousOf(proposal)]).proposals
  assert.match(known?.nextStep ?? '', /Nada a enviar/)
  const [changed] = buildProposals(context, [divergence]).proposals
  assert.match(changed?.nextStep ?? '', /outro resultado/)
})

test('known proposals produce no material', async (t) => {
  const { context, proposal } = await one(t)
  for (const proposals of [[], [{ ...proposal, state: 'known' as const }]])
    assert.deepEqual(buildMaterial(context, proposals), {
      status: 'empty',
      reason: null,
      files: [],
      catalogSources: [],
      missingGrants: [],
      remaining: 0,
    })
})

test('a revoked source of the prefix blocks the material', async (t) => {
  const { context, proposals } = await one(t)
  const revoked = ['automacao-reservas.0123.test']
  const material = buildMaterial({ ...context, revoked }, proposals)
  assert.deepEqual(
    [material.status, material.reason, material.files, material.catalogSources],
    ['blocked', 'revoked-source', [], []],
  )
  const other = buildMaterial({ ...context, revoked: ['automacao-reservas2.x'] }, proposals)
  assert.equal(other.status, 'preview-required')
})

test('grants already in the scope are not reported as missing', async (t) => {
  const { context, proposals } = await one(t)
  const material = buildMaterial(context, proposals)
  const [id] = material.missingGrants
  assert.ok(id)
  const view = { ...context.view, excluded: [id] }
  assert.deepEqual(buildMaterial({ ...context, view }, proposals).missingGrants, [])
  const item = {
    id: 'kb:1',
    source: id,
    kind: 'test' as const,
    origin: 'x',
    line: 1,
    version: '2',
    text: 'x',
    stale: false,
    digest: 'd'.repeat(64),
  }
  const stored = { ...context.view, items: [item] }
  assert.deepEqual(buildMaterial({ ...context, view: stored }, proposals).missingGrants, [])
})

test('file size and record count limits leave the rest for the next exchange', async (t) => {
  const { context, proposal } = await one(t)
  const many = (count: number, text: string) =>
    Array.from({ length: count }, (_, index) => ({ ...proposal, id: String(index), text }))
  const large = buildMaterial(context, many(70, 'x'.repeat(4000)))
  assert.equal(large.files[0]?.records, 61)
  assert.equal(large.remaining, 9)
  assert.ok(Buffer.byteLength(large.files[0]?.content ?? '') <= 240 * 1024)
  const short = buildMaterial(context, many(1005, 'x'))
  assert.equal(short.files[0]?.records, 1000)
  assert.equal(short.remaining, 5)
})

test('the material passes the real preview as observations without claims', async (t) => {
  const options = trials([mismatch()], true)
  const items = [requirement({ condition: '@claim x = 1' })]
  const { context, proposals } = await one(t, { ...options, items })
  const material = buildMaterial(context, proposals)
  assert.deepEqual(
    material.catalogSources.map(({ kind }) => kind),
    ['test', 'evidence'],
  )
  const space = workspace(t)
  for (const file of material.files) space.save(file.path, file.content)
  const { organization, product, version, asOf } = context.view
  const sources = material.catalogSources.map(({ id }) => id)
  const entry = { organization, product, version, name: 'Reservas' }
  space.save('catalog.json', { products: [{ ...entry, sources: material.catalogSources }] })
  const scope = { organization, product, version, asOf, sources, blind: false }
  const result = preview(space.root, scope, 'catalog.json')
  assert.deepEqual(result.issues, [])
  assert.ok(result.token)
  assert.deepEqual(
    result.items.map(({ kind, claim }) => [kind, claim]),
    [
      ['test', undefined],
      ['evidence', undefined],
    ],
  )
  assert.deepEqual(
    result.items.map(({ text }) => text).sort(),
    proposals.map(({ text }) => text).sort(),
  )
})
