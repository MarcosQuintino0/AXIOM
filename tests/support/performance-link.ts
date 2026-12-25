import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import type { Delivery } from '../../src/contracts/product-map.js'
import { save } from '../../src/core/persistence/json.js'
import { present } from './fixtures.js'
import { temporary } from './product-map-evidence.js'

export const API = 'GET /orders'
export const FIELD = 'items[].total'

const delivery: Delivery = {
  organization: 'north',
  product: 'orders-lab',
  version: '3.1',
  environment: 'lab',
  profile: 'synthetic',
  components: { api: 'api-7' },
}
const statement = 'Each listed order item keeps its computed amount'

/** UTC calendar day at a distance from today. */
export const day = (offset = 0) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

interface LinkOptions {
  address?: string
  claim?: { key: string; value: string }
  /** False keeps the rule without the decision that the map cites. */
  reviewed?: boolean
  /** Day of the ingestion, of the review and of the grant. */
  recordedOn?: string
  grantedOn?: string
  validTo?: string
}

const rule = (claim: { key: string; value: string }): KnowledgeItem => ({
  kind: 'rule',
  id: 'amount-rule',
  source: 'rules',
  version: delivery.version,
  origin: 'rule.md',
  line: 4,
  text: statement,
  claim,
})

function decision(
  scope: KnowledgeScope,
  cited: { digest: string; revision: number },
  change: { id: string; source: string; verdict: 'confirmed' | 'refuted'; validTo: string },
): KnowledgeDecision {
  return {
    kind: 'decision',
    id: change.id,
    source: change.source,
    version: delivery.version,
    origin: 'review.md',
    line: 2,
    text: 'Review of the amount rule',
    derivedFrom: ['amount-rule'],
    validFrom: scope.asOf,
    validTo: change.validTo,
    review: {
      organization: delivery.organization,
      product: delivery.product,
      revision: cited.revision,
      reviewedOn: scope.asOf,
      author: 'marina',
      reviewer: 'helena',
      verdict: change.verdict,
      reason: 'Compared with the accepted requirement',
      references: [{ id: 'amount-rule', digest: cited.digest }],
    },
  }
}

/** Store the rule and, unless told otherwise, its independent approval through the real API. */
function storeKnowledge(root: string, options: LinkOptions) {
  const recordedOn = options.recordedOn ?? day()
  const scope: KnowledgeScope = {
    organization: delivery.organization,
    product: delivery.product,
    version: delivery.version,
    asOf: recordedOn,
    sources: ['audit', 'reviews', 'rules', 'observations'],
    blind: false,
  }
  const claim = options.claim ?? { key: `response-field:${API}#${FIELD}`, value: 'required' }
  const first = ingestKnowledge(root, scope, { items: [rule(claim)] })
  const { digest } = present(first.items[0])
  const validTo = options.validTo ?? day(1)
  if (options.reviewed !== false) {
    const change = { id: 'review-1', source: 'reviews', verdict: 'confirmed' as const, validTo }
    const cited = { digest, revision: first.revision }
    ingestKnowledge(root, scope, { items: [decision(scope, cited, change)] })
  }
  /** Record a later direct refutation of the approved rule. */
  const refute = () => {
    const change = { id: 'audit-1', source: 'audit', verdict: 'refuted' as const, validTo }
    const cited = { digest, revision: first.revision + 1 }
    ingestKnowledge(root, scope, { items: [decision(scope, cited, change)] })
  }
  const revoke = () => ingestKnowledge(root, scope, { items: [], revoked: ['rules'] })
  const examine = (target: string, verdict: 'confirmed' | 'refuted') => {
    const observation: KnowledgeItem = {
      id: 'sample',
      kind: 'evidence',
      source: 'observations',
      origin: 'sample.md',
      line: 1,
      version: delivery.version,
      text: 'An observed difference',
    }
    const view = ingestKnowledge(root, scope, { items: [observation] })
    const change = { id: 'review-sample', source: 'audit', verdict, validTo }
    const draft = decision(scope, { digest, revision: view.revision }, change)
    const parents = ['amount-rule', observation.id]
    const references = parents.map((id) => ({
      id,
      digest: present(view.items.find((item) => item.id === id)).digest,
    }))
    const review = { ...draft.review, target, references }
    ingestKnowledge(root, scope, { items: [{ ...draft, derivedFrom: parents, review }] })
    return draft.id
  }
  return { scope, digest, refute, revoke, examine }
}

/** A binding with a sealed session whose folder does not exist: nothing may open it. */
const session = {
  bindings: [
    {
      id: 'amount-test',
      criterion: 'amount',
      revision: 'r1',
      test: 'List the amounts',
      kind: 'automated',
      status: 'reviewed',
      reviewer: 'anita',
      testRevision: 'plan-1',
      sessionStep: 1,
    },
  ],
  sessions: [
    {
      path: 'absent-session',
      session: 's1',
      missionHash: 'hash-1',
      links: [
        {
          binding: 'amount-test',
          link: 'L1',
          rule: 'C1',
          run: 'R1',
          step: 1,
          planHash: 'plan-1',
          resultHash: 'result-1',
        },
      ],
    },
  ],
}

function writeMission(root: string, address = 'http://127.0.0.1:9') {
  const version = (name: string) => {
    mkdirSync(join(root, name))
    writeFileSync(
      join(root, name, 'server.cjs'),
      `// ${name}\nrequire('node:fs').writeFileSync('../started', 'x')\n`,
    )
    return { descricao: name, pasta: name, comando: [process.execPath, 'server.cjs'] }
  }
  writeFileSync(join(root, 'restore.cjs'), `require('node:fs').writeFileSync('restored', 'x')\n`)
  save(join(root, 'missao.json'), {
    produto: delivery.product,
    autorizacao: { responsavel: 'Teste', inicio: day(-1), fim: day(1) },
    pasta_k6: 'k6',
    fontes: ['original'],
    api: { endereco: address, saude: '/health' },
    restaurar: [process.execPath, 'restore.cjs'],
    versoes: { original: version('original'), alterada: version('alterada') },
    limites: { requisicoes_por_segundo: 5, minutos: 1, erro_maximo_percentual: 1 },
  })
}

/**
 * QA root with a mission, an approved rule in the real store, a map, its request and the link.
 * The mission declares no database: a comparison that passes the link stops at the load check.
 */
export async function linkWorkspace(t: TestContext, options: LinkOptions = {}) {
  const root = temporary(t, 'performance-link-')
  const knowledge = storeKnowledge(root, options)
  writeMission(root, options.address)
  const run = (args: string[]) => performanceCommand([...args, '--missao', 'missao.json'], root)
  const identity = await run(['identidade'])
  const [, missionDigest, originalDigest] = present(
    /^missionDigest: ([a-f0-9]{64})\noriginalDigest: ([a-f0-9]{64})$/.exec(identity),
  )
  const criterion: Record<string, unknown> = {
    id: 'amount',
    revision: 'r1',
    layer: 'backend',
    module: 'Orders',
    area: 'List',
    operation: API,
    expected: statement,
    source: 'policy',
    authority: 'candidate',
    mode: 'automated',
    risk: 'high',
  }
  const files: Record<string, Record<string, unknown>> = {
    'grant.json': { ...knowledge.scope, asOf: options.grantedOn ?? day() },
    'map.json': {
      schema: 1,
      delivery,
      criteria: [criterion],
      observations: [],
      ...session,
      inventory: {},
      knowledge: {
        scopeFile: 'grant.json',
        references: [
          {
            criterion: 'amount',
            item: 'amount-rule',
            decision: 'review-1',
            digest: knowledge.digest,
          },
        ],
      },
    },
    'request.json': {
      schema: 1,
      blind: false,
      delivery,
      criterion: 'amount',
      revision: 'r1',
      scopeFile: 'grant.json',
    },
    'link.json': {
      schema: 1,
      blind: false,
      missionDigest,
      originalDigest,
      delivery,
      map: 'map.json',
      request: 'request.json',
      api: API,
    },
    'requests.json': { requisicoes: [{ caminho: '/orders?page=1' }] },
  }
  /** Rewrite one file with some of its fields changed. */
  const change = (name: string, fields: Record<string, unknown> = {}) =>
    save(join(root, name), { ...present(files[name]), ...fields })
  for (const name of Object.keys(files)) change(name)
  const linked = ['--api', API, '--equivalencia', 'requests.json', '--vinculo', 'link.json']
  const preview = (args = linked) => run(['conferir-equivalencia', ...args])
  const compare = (mode: string[], args = linked) =>
    run(['comparar', ...mode, ...args, '--original', 'original', '--alterada', 'alterada'])
  return { root, knowledge, criterion, change, run, preview, compare }
}

export type LinkWorkspace = Awaited<ReturnType<typeof linkWorkspace>>

/** No version, restore command, copy, diff or round came out of the refused command. */
export function assertNothingRan(root: string) {
  for (const marker of ['started', 'restored']) assert.equal(existsSync(join(root, marker)), false)
  const results = join(root, '.qa', 'performance')
  if (!existsSync(results)) return
  const written = readdirSync(results, { recursive: true, withFileTypes: true })
  assert.deepEqual(
    written.filter((entry) => entry.isFile()).map((entry) => entry.name),
    [],
  )
}

/** The message of a refusal, after checking that it repeats nothing private. */
export async function refusal(root: string, command: Promise<string>): Promise<string> {
  const message = await command.then(
    () => assert.fail('Expected a refusal'),
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )
  const details = [root, statement, FIELD, '/orders', delivery.product, 'amount', 'helena', '.json']
  for (const detail of details) assert.ok(!message.includes(detail), 'Refusal leaked ' + detail)
  return message
}
