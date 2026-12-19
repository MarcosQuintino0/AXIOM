import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type {
  KnowledgeDecision,
  KnowledgeItem,
  KnowledgeScope,
  KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { digest } from '../../src/core/shared/hash.js'
import type { CoverageLedger } from '../../src/modules/automation/diagnostics/coverage.js'
import { type Build, link, manifest, pointer } from './coverage-fixtures.js'

/** Synthetic operational lab for the QA_OPERATIONAL entry. Every value is fictitious. */
const product = 'synthetic-records'
export const reference = { source: 'criteria:DELETE', revision: 'c1' }
export const grantedSources = ['coverage', 'decisions', 'events', 'playwright', 'rules', 'sprints']
export const testScope = {
  organization: 'example',
  product,
  environment: 'lab',
  project: 'records-suite',
  profile: 'default',
  testRevision: 'persistence-v1',
}

function deliveryOf(name: string) {
  return {
    organization: 'example',
    product: name,
    version: '2',
    environment: 'lab',
    profile: 'default',
    components: { api: 'r2' },
  }
}

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

const json = (path: string, value: unknown) =>
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))

interface Options {
  access?: 'read' | 'record'
  ticket?: boolean
}

/**
 * Registry, private home and mission workspace in a temporary folder. Enables
 * QA_OPERATIONAL=1 and restores both variables after the test.
 */
export function operationalLab(t: TestContext, options: Options = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'qa-operational-')))
  const registry = join(base, 'registry.json')
  const saved = [process.env.QA_PRODUCT_REGISTRY, process.env.QA_OPERATIONAL]
  t.after(() => {
    restore('QA_PRODUCT_REGISTRY', saved[0])
    restore('QA_OPERATIONAL', saved[1])
    rmSync(base, { recursive: true, force: true, maxRetries: 3 })
  })
  const profiles: object[] = []
  const add = (id: string, name: string, workspace = join(base, id + '-team')) => {
    const delivery = deliveryOf(name)
    const home = join(base, 'products', id)
    mkdirSync(join(workspace, 'inputs', 'proofs'), { recursive: true })
    mkdirSync(home, { recursive: true })
    json(join(workspace, 'mission.json'), {
      url: 'http://127.0.0.1:3311',
      mode: options.ticket ? 'ticket' : 'explore',
      prompt: 'Excluir somente o registro alvo',
      authorized: true,
      blind: false,
      environment: 'lab',
      project: name,
      version: '2',
      mapDelivery: delivery,
      ...(options.ticket && { ticket: { title: 'Exclusão', description: 'Excluir o alvo' } }),
    })
    const scope: KnowledgeScope = {
      organization: 'example',
      product: name,
      version: '2',
      asOf: '2026-07-01',
      sources: grantedSources,
      blind: false,
    }
    json(join(home, 'scope.json'), scope)
    profiles.push({ id, workspace, access: options.access ?? 'record', delivery, integrations: [] })
    json(registry, { schema: 1, products: profiles })
    return { root: workspace, home, scope, delivery }
  }
  const primary = add('records', product)
  process.env.QA_PRODUCT_REGISTRY = registry
  process.env.QA_OPERATIONAL = '1'
  const { root } = primary
  const stage = (name: string, value: unknown) => json(join(root, 'inputs', name + '.json'), value)
  return {
    ...primary,
    base,
    add,
    stage,
    /** Operator manifest with valid defaults; `undefined` values drop a field. */
    operation(overrides: Record<string, unknown> = {}) {
      stage('operation', {
        schema: 1,
        delivery: primary.delivery,
        source: reference.source,
        revision: reference.revision,
        run: 'run-7',
        testRevision: testScope.testRevision,
        project: testScope.project,
        sources: grantedSources,
        previous: '1',
        ...overrides,
      })
    },
    proof(raw: string) {
      json(join(root, 'inputs', 'proofs', digest(raw) + '.json'), raw)
    },
    twin() {
      profiles.push({ ...profiles[0], id: 'records-twin' })
      json(registry, { schema: 1, products: profiles })
    },
    /** Replace every knowledge database of the home with unreadable bytes. */
    damageKnowledge() {
      const folder = join(primary.home, '.qa', 'knowledge')
      for (const file of readdirSync(folder)) writeFileSync(join(folder, file), 'not a database')
    },
  }
}

type Slot<T> = { status: string; data?: T; reason?: string }

/** Selectors of the deterministic manual query, each one reading a single area. */
export const areas: Record<string, 'history' | 'report' | 'proof' | 'events'> = {
  history: 'history',
  playwright: 'report',
  coverage: 'proof',
  events: 'events',
}

export type ProductData = {
  status: string
  product: string
  delivery: unknown
  executionStarted: boolean
  ticket?: { title: string; description: string } | null
  evidence?: {
    status?: string
    reason?: string
    report?: Slot<{ attempts: unknown[] }>
    proof?: Slot<{
      verdict: string
      reason: string
      proofs: { accepted: boolean; problem?: string }[]
    }>
    events?: Slot<{
      recommendations: { eventId: string; execution: string }[]
      excluded: { eventId: string | null; reason: string }[]
      actions: { recommended: number; excluded: number; triggered: number; externalWrites: number }
    }>
    history?: Slot<{
      offered: string[]
      consulted: string[]
      used: { id: string; source: string; text: string }[]
      decision: string
      proposals: { id: string }[]
      status: { state: string; conflicts: unknown[] }
    }>
  }
}

/** Query one area exactly as the operator would, with no router or workflow. */
export function data(root: string, selector: string) {
  return main<ProductData>(root, ['product-data', selector])
}

/** Serialized coverage proof bound to the lab scope, criterion and the given delivery. */
export function proofBytes(build: Build, delivery: string) {
  return manifest('persistence', build, 'run-' + build, delivery)
    .replaceAll('"isolated-local"', '"lab"')
    .replaceAll('"criteria/DELETE-REMOVES-ONLY-TARGET"', JSON.stringify(reference.source))
}

export function coverageLedger(defective: string, corrected: string, revoked: string[] = []) {
  const ledger: CoverageLedger = {
    schema: 1,
    link: { ...link('persistence'), scope: testScope, criterion: reference },
    plan: { source: 'missions/M-AUT-02/plan.md', revision: 'p1' },
    proofs: [
      pointer('defective', defective, 'M-AUT-02', 'session-a'),
      pointer('corrected', corrected, 'M-RET-03', 'session-b'),
    ],
    revocations: revoked.map((sha256) => ({ sha256, reason: 'Withdrawn by the reviewer' })),
  }
  return ledger
}

export function observation(overrides: Record<string, unknown> = {}) {
  return {
    criterion: reference,
    scope: testScope,
    delivery: '2',
    channel: 'api',
    path: ['records', 'REC-1', 'state'],
    actual: 'active',
    expected: 'absent',
    ...overrides,
  }
}

/** Playwright JSON report with one spec, one project and one qa-observation attachment. */
export function playwrightReport(entry: object, status = 'failed') {
  const body = Buffer.from(JSON.stringify(entry)).toString('base64')
  const attachments = [{ name: 'qa-observation', contentType: 'application/json', body }]
  const tests = [{ projectName: testScope.project, results: [{ retry: 0, status, attachments }] }]
  return {
    suites: [
      { specs: [{ id: 'records-spec-1', file: 'records.spec.ts', title: 'DEL-01', tests }] },
    ],
  }
}

function event(id: string, name: string, sequence: number) {
  const change = 'change-' + id
  return { id, kind: 'merge', product: name, version: '2', sequence, change, reason: 'r', cost: 1 }
}

export function inbox(expires = '2026-08-01', organization = 'example') {
  return {
    organization,
    expires,
    events: [event('merge-1', product, 1), event('merge-2', 'other-records', 2)],
  }
}

export function sprintExport(value: string, revision = 1) {
  return {
    system: 'zoho-sprints-export',
    organization: 'example',
    product,
    version: '2',
    day: '2026-06-30',
    id: 'sprint-1',
    revision,
    response: {
      status: 'success',
      items: [
        {
          itemId: '101',
          itemName: 'Excluir registro',
          requirement: { key: reference.source, value },
        },
      ],
    },
  }
}

export function rule(id: string, value: string): KnowledgeItem {
  return {
    id,
    source: 'rules',
    kind: 'rule',
    origin: 'manual/rules.md',
    line: 1,
    version: '2',
    text: 'Excluir remove o registro em ' + value,
    claim: { key: reference.source, value },
  }
}

export function decision(
  view: KnowledgeView,
  parent: string,
  reviewedOn = '2026-07-01',
  validTo = '2026-12-31',
): KnowledgeDecision {
  const cited = view.items.find((item) => item.id === parent)
  if (!cited) throw new Error('Missing cited rule ' + parent)
  return {
    id: 'review-' + parent,
    source: 'decisions',
    kind: 'decision',
    origin: 'manual/decisions.md',
    line: 1,
    version: '2',
    text: 'Revisão independente de ' + parent,
    derivedFrom: [parent],
    validFrom: reviewedOn,
    validTo,
    review: {
      organization: 'example',
      product,
      revision: view.revision,
      reviewedOn,
      author: 'analyst',
      reviewer: 'reviewer',
      verdict: 'confirmed',
      reason: 'Confirmado contra a política sintética',
      references: [{ id: parent, digest: cited.digest }],
    },
  }
}
