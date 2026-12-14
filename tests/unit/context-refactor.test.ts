import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { SourceLine, SourceSignal } from '../../src/context/evidence-types.js'
import { impact } from '../../src/context/impact.js'
import { analyzeLines, importCandidates } from '../../src/context/impact-signals.js'
import { buildContext } from '../../src/context/index.js'

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'qa-context-contract-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

function signals(lines: SourceLine[], source = 'src/invoice.ts') {
  const results: SourceSignal[] = []
  analyzeLines(lines, source, source.endsWith('.yml') ? 'document' : 'file', (signal) =>
    results.push(signal),
  )
  return results
}

test('a multiline import and a request anchor to the edited line and retain their full source range', () => {
  const result = signals([
    { line: 7, text: 'import {' },
    { line: 8, text: '  calculateFee,', edited: true, version: 'head' },
    { line: 9, text: '} from "./fees.js"' },
    { line: 10, text: 'fetch(' },
    {
      line: 11,
      text: '"/billing/fees?currency=USD", { method: "PATCH" })',
      edited: true,
      version: 'head',
    },
  ])
  assert.deepEqual(
    result.map(({ type, role, value, line, version, startLine, endLine }) => ({
      type,
      role,
      value,
      line,
      version,
      startLine,
      endLine,
    })),
    [
      {
        type: 'import',
        role: 'import',
        value: './fees.js',
        line: 8,
        version: 'head',
        startLine: 7,
        endLine: 9,
      },
      {
        type: 'endpoint',
        role: 'consumer',
        value: 'PATCH /billing/fees',
        line: 11,
        version: 'head',
        startLine: 10,
        endLine: 11,
      },
    ],
  )
  assert.deepEqual(importCandidates('./fees.js', 'src/invoice.ts', '.'), [
    'src/fees.js',
    'src/fees.ts',
    'src/fees.tsx',
    'src/fees.jsx',
  ])
})

test('discontinuous source slices reset comment, SQL and OpenAPI state', () => {
  const code = signals([
    { line: 1, text: '/*' },
    { line: 2, text: 'export class Skipped {}' },
    { line: 7, text: 'export class Invoice {}' },
    { line: 8, text: 'SELECT price' },
    { line: 9, text: 'FROM invoices' },
    { line: 12, text: 'FROM phantom' },
  ])
  assert.deepEqual(
    code.map(({ type, value }) => [type, value]),
    [
      ['symbol', 'Invoice'],
      ['table', 'invoices'],
    ],
  )
  const api = signals(
    [
      { line: 3, text: 'paths:' },
      { line: 4, text: '  /invoice/{id}:' },
      { line: 5, text: '    get:' },
      { line: 6, text: '      post:' },
      { line: 9, text: '    patch:' },
    ],
    'contract.yml',
  )
  assert.deepEqual(
    api.map(({ value }) => value),
    ['GET /invoice/{}'],
  )
})

test('known Python, Rust and Ruby imports map to candidate files without source reads', () => {
  const refs = (text: string, file: string) =>
    signals([{ line: 1, text }], file).map(({ value }) => value)
  assert.deepEqual(refs('from .payment import Fee as Base, Tax', 'pkg/main.py'), [
    '.payment',
    '.payment.Fee',
    '.payment.Tax',
  ])
  assert.deepEqual(importCandidates('.payment', 'pkg/main.py', '.'), [
    'pkg/payment.py',
    'pkg/payment/__init__.py',
  ])
  assert.deepEqual(refs('use crate::payment::Fee;', 'pkg/src/main.rs'), ['crate::payment::Fee'])
  assert.deepEqual(importCandidates('crate::payment::Fee', 'pkg/src/main.rs', 'pkg'), [
    'pkg/src/payment/Fee.rs',
    'pkg/src/payment/Fee/mod.rs',
    'pkg/src/payment.rs',
    'pkg/src/payment/mod.rs',
  ])
  assert.deepEqual(refs('require_relative "fee"', 'pkg/app.rb'), ['./fee'])
})

test('context budgets truncate text before losing the identity and source of the ticket', async (t) => {
  const root = await workspace(t)
  await writeFile(join(root, 'invoice.ts'), 'invoice fee'.repeat(100))
  const mission = {
    mode: 'ticket',
    ticket: {
      id: 'INV',
      title: 'Invoice',
      description: 'invoice'.repeat(160),
      acceptanceCriteria: ['one fee'],
    },
    sources: ['invoice.ts'],
  }
  for (const limit of [2, 17, 18, 300, 540, 780, 1100, 12000]) {
    const output = await buildContext({ root, mission, limit })
    assert.ok(JSON.stringify(output).length <= limit)
    if (limit < 18) assert.deepEqual(output, {})
    if (limit === 18) assert.deepEqual(output, { truncated: true })
    if (limit >= 540) {
      assert.equal(output.ticket?.id, 'INV')
      assert.deepEqual(output.ticket?.acceptanceCriteria, ['one fee'])
      assert.equal(output.provenance?.ticket?.system, 'mission')
    }
    if (limit === 12000) assert.equal(output.truncated, undefined)
  }
})

test('ambiguous local imports stay unlinked while workspace lines keep their provenance', async (t) => {
  const root = await workspace(t)
  await writeFile(join(root, 'fees.ts'), 'export const amount=1')
  await writeFile(join(root, 'fees.js'), 'export const amount=2')
  await writeFile(join(root, 'fees.test.ts'), 'import { amount } from "./fees.js"')
  const result = await impact({
    root,
    mission: { mode: 'explore', sources: ['fees.ts', 'fees.js', 'fees.test.ts'] },
  })
  assert.deepEqual(
    result.gaps.find((gap) => gap.code === 'ambiguous-local-import'),
    { code: 'ambiguous-local-import', source: 'fees.test.ts', line: 1 },
  )
  assert.equal(
    result.edges.some((edge) => edge.kind === 'tested-by'),
    false,
  )
  assert.deepEqual(
    result.provenance.files.map(({ source, kind }) => [source, kind]),
    [
      ['fees.ts', 'file'],
      ['fees.js', 'file'],
      ['fees.test.ts', 'test'],
    ],
  )
})
