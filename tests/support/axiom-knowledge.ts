/** Synthetic knowledge homes linked to panel products, all inside one temporary folder. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { productSpace } from '../../src/modules/axiom/center.js'
import type { Repository } from '../../src/modules/axiom/products.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { present } from './fixtures.js'

export const hostile = '"><img src=x onerror=alert(1)>'

export const scopeFor = (product: string): KnowledgeScope => ({
  organization: 'acme',
  product,
  version: '1.0',
  asOf: '2026-01-05',
  sources: ['rules', 'proofs', 'decisions', 'audits', 'extra'],
  blind: false,
})

export function item(
  id: string,
  source: string,
  text: string,
  extra: Partial<KnowledgeItem> = {},
): KnowledgeItem {
  const origin = `C:/private/exports/${source}.md`
  return { id, source, kind: 'rule', origin, line: 1, version: '1.0', text, ...extra }
}

const claim = (key: string, value: string) => ({ claim: { key, value } })

const seeds = [
  item('fee', 'rules', 'Reembolso é aceito em até trinta dias. Depois disso é recusado.'),
  item('guess', 'rules', 'Todo reembolso exige aprovação do gerente.'),
  item('old', 'rules', 'Reembolso parcial não é permitido.'),
  item('freight', 'rules', 'Frete grátis acima de R$ 100.', claim('freight', 'free')),
  item('proof', 'proofs', 'A API recusou um reembolso no dia 31.', {
    kind: 'evidence',
    derivedFrom: ['fee'],
  }),
  item('seen-freight', 'proofs', 'A API cobrou frete em um pedido de R$ 150.', {
    kind: 'test',
    derivedFrom: ['freight'],
    ...claim('freight', 'paid'),
  }),
]

function decision(
  view: KnowledgeView,
  target: string,
  verdict: 'confirmed' | 'refuted',
): KnowledgeDecision {
  const { organization, product, asOf, version } = view
  const found = present(view.items.find((entry) => entry.id === target))
  const source = verdict === 'confirmed' ? 'decisions' : 'audits'
  return {
    id: `${verdict}-${target}`,
    source,
    kind: 'decision',
    origin: 'reviews.md',
    line: 1,
    version,
    text: 'Independent assessment',
    derivedFrom: [target],
    validFrom: asOf,
    validTo: '2026-01-31',
    review: {
      organization,
      product,
      revision: view.revision,
      reviewedOn: asOf,
      author: 'operator',
      reviewer: 'auditor',
      verdict,
      reason: verdict === 'refuted' ? 'A política mudou.' : 'Conferido no manual.',
      references: [{ id: target, digest: found.digest }],
    },
  }
}

/** `fee` approved, `guess` unreviewed, `old` refuted, `freight` approved and observed apart. */
export function seedBase(home: string, scope: KnowledgeScope) {
  const first = ingestKnowledge(home, scope, { items: seeds })
  return ingestKnowledge(home, scope, {
    items: [
      decision(first, 'fee', 'confirmed'),
      decision(first, 'freight', 'confirmed'),
      decision(first, 'old', 'refuted'),
    ],
  })
}

/** Name and content of every file below a folder, to prove that nothing changed. */
export const contents = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [path, entry.isFile() ? readFileSync(path).toString('base64') : 'folder']
    })
    .toSorted()

export function knowledgeFixture(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-knowledge-'))
  const spaces: Workspace[] = []
  context.after(async () => {
    for (const space of spaces) await space.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  const folder = join(root, 'panel')
  mkdirSync(folder)
  const home = (name: string, scope: object = scopeFor(name)) => {
    const path = join(root, name)
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'scope.json'), JSON.stringify(scope))
    return path
  }
  const space = (id: string, repositories: Repository[] = []) => {
    const made = productSpace(
      { id, name: id, base: '', repositories },
      { folder, allowAssistant: false, delay: 1 },
    )
    spaces.push(made)
    return made
  }
  const entry = (id: string, path = join(root, id)) => ({
    id,
    home: path,
    organization: 'acme',
    product: id,
  })
  const link = (...products: object[]) =>
    writeFileSync(join(folder, 'knowledge.json'), JSON.stringify({ schema: 1, products }))
  const props = (target: Workspace, query = '', id = '') => ({
    space: target,
    key: 'key',
    id,
    view: '',
    params: new URLSearchParams(query),
  })
  return { root, folder, home, space, entry, link, props }
}
