import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { dataAttemptKey } from '../../src/modules/automation/api/data/attempt.js'
import { contrastCommand } from '../../src/modules/automation/collect.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { deliveryIdentity } from '../../src/modules/automation/link.js'
import type { promotionCommand } from '../../src/modules/automation/promotion/index.js'

export type Kind = 'response' | 'persistence' | 'screen'
export type Opinion = Awaited<ReturnType<typeof promotionCommand>>

function deployment(build: string) {
  return {
    organization: 'qa',
    product: 'warehouse',
    environment: 'lab',
    profile: 'standard',
    version: build,
    components: { api: build },
  }
}
export const good = deployment('build-good')
export const bad = deployment('build-bad')
export const token = (delivery: typeof good) => deliveryIdentity(delivery).token
const run = '["R1",0,0]'
const resource = '/stock/bin-1'

export function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-promotion-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const save = (name: string, data: unknown) =>
    writeFileSync(join(root, name + '.json'), JSON.stringify(data))
  return { root, save }
}

type Workspace = ReturnType<typeof workspace>

function traces(kind: Kind, value: number) {
  const layer = kind === 'screen' ? 'ui' : 'api'
  const target = kind === 'screen' ? 'quantity' : 'response'
  const field = kind === 'screen' ? 'text' : 'quantity'
  const reading =
    kind === 'persistence'
      ? [
          {
            kind: 'observation',
            sequence: 1,
            subject: { stage: 'api', target: resource, field },
            value: 5,
          },
          {
            kind: 'observation',
            sequence: 2,
            subject: { stage: 'persistence', target: resource, field },
            value,
          },
        ]
      : [{ kind: 'observation', sequence: 1, subject: { stage: layer, target, field }, value }]
  const sequence = reading.length + 1
  const comparison = {
    kind: 'comparison',
    sequence,
    actual: sequence - 1,
    expected: { kind: 'literal', value: 8 },
  }
  return {
    events: [...reading, comparison],
    terminal: value === 8 ? { kind: 'passed' } : { kind: 'failed', sequence },
  }
}

function scopeOf(kind: Kind) {
  const web = kind === 'screen'
  return {
    organization: 'qa',
    product: 'warehouse',
    environment: 'lab',
    profile: web ? 'playwright' : 'api',
    project: web ? 'warehouse-web' : 'warehouse-api',
    testRevision: 't1',
  }
}

/**
 * Write the facts and both captured sides of one contrast, returning its reviewed records.
 * The contrast may prove another criterion and capture several repeats of its test.
 */
export async function contrastCase(
  { root, save }: Workspace,
  number: number,
  kind: Kind,
  { criterion = number, repeats = 1 } = {},
) {
  const names = { id: 'C' + criterion, binding: 'B' + number, test: 'A' + number }
  const layer = kind === 'screen' ? ('frontend' as const) : ('backend' as const)
  const scope = scopeOf(kind)
  const attempts = Array.from({ length: repeats }, (_, repeat) => ({
    run: 'R1',
    caseId: names.test,
    repeat,
    retry: 0,
  }))
  const source = 'rules#' + criterion
  save('facts-' + number, {
    id: names.test,
    product: 'warehouse',
    criterion: names.id,
    revision: '1',
    layer,
    subject: 'quantity',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    ...(kind === 'persistence' && { readback: { resource, initial: 5 } }),
    sources: [
      {
        kind: 'requirement',
        ref: source,
        revision: '1',
        status: 'approved',
        reviewer: 'owner',
        expected: 8,
      },
    ],
  })
  const side = (name: string, delivery: typeof good, value: number) => {
    const files = attempts.map((attempt) => {
      const file = name + '-' + number + (attempt.repeat ? '-' + attempt.repeat : '')
      save(file, { scope, delivery: token(delivery), attempt, ...traces(kind, value) })
      return file + '.json'
    })
    return { delivery: token(delivery), expected: attempts, files }
  }
  save('contrast-' + number, {
    schema: 1,
    facts: 'facts-' + number + '.json',
    scope,
    baseline: side('good', good, 8),
    contrast: side('bad', bad, 3),
  })
  const proof = await contrastCommand(root, ['contrast-' + number + '.json'])
  return records(names, layer, scope.project, {
    source,
    evidenceHash: proof.evidenceHash,
    readback: kind === 'persistence',
  })
}

function records(
  names: { id: string; binding: string; test: string },
  layer: 'frontend' | 'backend',
  project: string,
  proof: { source: string; evidenceHash: string; readback: boolean },
) {
  const criterion = {
    id: names.id,
    revision: '1',
    layer,
    module: 'Storage',
    area: 'Stock',
    expected: 'Eight units remain',
    source: proof.source,
    authority: 'approved',
    reviewer: 'owner',
    mode: 'automated',
    risk: 'medium',
  }
  const binding = {
    id: names.binding,
    criterion: names.id,
    revision: '1',
    test: names.test,
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'qa',
    assertion: 'quantity = 8',
    testRevision: 't1',
  }
  const link = {
    plan: 'contrast-' + names.binding.slice(1) + '.json',
    project,
    binding: names.binding,
    side: 'baseline',
    counterpart: bad,
    reviewer: 'qa',
    evidenceHash: proof.evidenceHash,
    approved: {
      rule: criterion.expected,
      assertion: binding.assertion,
      subject: 'quantity',
      expected: 8,
      ...(proof.readback && { readback: { resource, initial: 5 } }),
    },
  }
  const required = {
    id: names.id,
    revision: '1',
    layer,
    binding: names.binding,
    testRevision: 't1',
    dataMode: 'read',
    runs: [run],
  }
  const planned = { id: names.id, revision: '1', layer, runs: [run], dataMode: 'read' }
  return { criterion, binding, link, required, planned, caseId: names.test, project }
}

export type Case = Awaited<ReturnType<typeof contrastCase>>

/** Declare the same data mode, and optionally the same proof kind, in the scope and the plan. */
export function declare(item: Case, dataMode: 'read' | 'write', proof?: string): Case {
  return {
    ...item,
    required: { ...item.required, dataMode },
    planned: { ...item.planned, dataMode, ...(proof && { proof }) },
  }
}

/** Save catalog, review, gate scope and pre-generation plan for the given cases. */
export function publish({ save }: Workspace, cases: Case[]) {
  const documents = {
    catalog: {
      schema: 1,
      delivery: good,
      criteria: cases.map((item) => item.criterion),
      bindings: cases.map((item) => item.binding),
      observations: [],
    },
    review: { schema: 1, delivery: good, links: cases.map((item) => item.link) },
    scope: {
      delivery: good,
      required: cases.map((item) => item.required),
      review: 'review.json',
      controlToken: token(good),
    },
    plan: { schema: 1, delivery: good, planned: cases.map((item) => item.planned) },
  }
  for (const [name, data] of Object.entries(documents)) save(name, data)
  return documents
}

/** A clean receipt and its reviewed index for every mandatory write. */
export function receipts({ save }: Workspace, cases: Case[], state = 'clean') {
  const links = cases.map((item, index) => {
    const { required, caseId } = item
    const attempt = dataAttemptKey({
      delivery: token(good),
      testRevision: required.testRevision,
      caseId,
      run,
    })
    const receipt = {
      schema: 1,
      reservation: '33e85785-fdcf-45f2-af6f-5d7280e98f3' + index,
      target: 'warehouse-local',
      area: 'trial',
      identity: { mission: 'm', suite: item.project, worker: 'worker-1', case: caseId, attempt },
      state,
      reason: null,
      recovered: false,
      resources: [{ key: 'item', id: '1', reference: 'ref', stage: 'undone' }],
      settlement: 'done',
      observation: 'e1',
      abandonment: null,
    }
    save('receipt-' + index, receipt)
    return {
      criterion: required.id,
      revision: required.revision,
      binding: required.binding,
      testRevision: required.testRevision,
      run,
      caseId,
      attempt,
      receipt: 'receipt-' + index + '.json',
      sha256: digest(JSON.stringify(receipt)),
    }
  })
  const index = {
    schema: 1,
    delivery: good,
    mission: 'm',
    suite: 'warehouse-api',
    target: 'warehouse-local',
    reviewer: 'qa',
    links,
  }
  save('cleanup', index)
  return index
}

export const withPlan = ['--plan', 'plan.json']
export const withCleanup = [...withPlan, '--cleanup', 'cleanup.json']

/** Run the public command and narrow its output to the promotion opinion. */
export async function promote(root: string, options = withPlan) {
  const result = await automationCommand(root, [
    'promotion',
    'catalog.json',
    'scope.json',
    ...options,
  ])
  return result as Opinion
}

export function codes(opinion: Opinion) {
  return opinion.reasons.map((reason) => reason.code)
}
