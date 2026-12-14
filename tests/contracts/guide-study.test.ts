import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { parseAnswer } from '../../scripts/readability/answer.js'
import { prepareStudy } from '../../scripts/readability/prepare.js'
import { measure, scoreStudy } from '../../scripts/readability/score.js'
import { digest, read, save } from '../../src/core/store.js'
import type { ExperimentResult } from '../../src/tools/browser.js'
import { present } from '../support/fixtures.js'

const answer = {
  reader: 'agent',
  identity: 'synthetic reader A',
  startedAt: '2026-12-14T01:25:00.000Z',
  finishedAt: '2026-12-14T01:25:18.250Z',
  actions: [
    { action: 'click', label: 'Nova simulação' },
    { action: 'fill', label: 'Quantidade', value: '2' },
    { action: 'click', label: 'Calcular' },
    { action: 'read', label: 'Total' },
  ],
  expected: '220 centavos',
  observed: '240 centavos',
  questions: [],
  ambiguities: [],
  gaps: [],
}

test('issued guide and independent reader actions agree only when Chromium reproduces the discrepancy', async (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'qa-reader-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const { reader, study, guideHash } = await prepareStudy(parent)
  assert.deepEqual(readdirSync(reader).sort(), ['form.json', 'guide.html', 'instructions.md'])
  const html = join(reader, 'guide.html')
  const source = readFileSync(html, 'utf8')
  assert.equal(digest(source), guideHash)
  assert.match(source, /Reprodução passo a passo/)
  assert.match(source, /Quantidade/)
  assert.equal(source, readFileSync(join(parent, study, '.qa', 'F1.html'), 'utf8'))
  assert.partialDeepStrictEqual(read(join(reader, 'form.json')), {
    study,
    guideHash,
    actions: [],
    expected: null,
    observed: null,
  })

  const file = join(parent, 'first.json')
  const other = join(parent, 'second.json')
  save(file, { study, guideHash, ...answer })
  save(other, {
    ...answer,
    study,
    guideHash,
    reader: 'human',
    identity: 'synthetic reader B',
    actions: answer.actions.with(1, { action: 'fill', label: 'Quantidade', value: '1' }),
    finishedAt: '2026-12-14T01:25:19.000Z',
    questions: ['Which invoice?'],
    ambiguities: ['Unit count'],
    gaps: ['Setup'],
  })

  const result = await scoreStudy(parent, study, [file, other])
  assert.equal(result.entries.length, 2)
  const agent = present(result.entries[0])
  assert.equal(agent.success, true)
  assert.equal(agent.actual, '240 centavos')
  assert.equal(agent.completeness, 1)
  assert.equal(agent.answer.readingMs, 18250)
  const human = present(result.entries[1])
  assert.equal(human.success, false)
  assert.equal(human.actual, '120 centavos')
  assert.equal(human.completeness, 0.25)
  assert.deepEqual(human.matches, { expected: true, observed: true, reproduced: false })
  assert.deepEqual(result.comparison, {
    sameOutcome: false,
    agentMinusHuman: { readingMs: -750, completed: 3, questions: -1, ambiguities: -1, gaps: -1 },
  })
  assert.partialDeepStrictEqual(read(result.path), { study, guideHash, entries: result.entries })
  await assert.rejects(scoreStudy(parent, study, [file, file]), /one reader per type/)
  writeFileSync(html, source + ' ')
  await assert.rejects(scoreStudy(parent, study, [file]), /changed since preparation/)
})

test('invalid timestamps, mixed studies and unsupported commands are rejected before replay', () => {
  const parse = (fields: Record<string, unknown>) =>
    parseAnswer({ ...answer, study: 'demo', guideHash: 'hash', ...fields }, 'demo', 'hash')
  assert.throws(() => parse({ study: 'other' }), /another guide/)
  assert.throws(() => parse({ guideHash: 'other' }), /another guide/)
  assert.throws(() => parse({ startedAt: '2026-02-31T00:00:00Z' }), /Invalid timestamp/)
  assert.throws(() => parse({ finishedAt: null }), /UTC timestamp/)
  assert.throws(() => parse({ finishedAt: '2026-12-14T01:24:58Z' }), /before starting/)
  assert.throws(() => parse({ gaps: [null] }), /reader notes/)
  assert.throws(() => parse({ actions: [{ action: 'fill', label: 'Quantity' }] }), /reader actions/)
  assert.throws(
    () => parse({ actions: [{ action: 'click', label: 'Calculate', css: 'button' }] }),
    /reader actions/,
  )
  assert.throws(() => parse({ actions: [{ action: 'api', label: 'Submit' }] }), /reader actions/)
  assert.equal(parse({ startedAt: null, finishedAt: null }).readingMs, null)
})

test('absent actions cannot be replaced with copied values and infrastructure errors stay unscored', () => {
  const empty = parseAnswer(
    { ...answer, study: 'demo', guideHash: 'hash', actions: [] },
    'demo',
    'hash',
  )
  const execution: ExperimentResult = {
    status: 'passed',
    observations: [],
    logs: [],
    artifacts: {},
    finalSnapshot: undefined,
    durationMs: 4,
    droppedLogs: 0,
    unsettledNetwork: undefined,
    error: undefined,
  }
  const result = measure(empty, execution)
  assert.equal(result.success, false)
  assert.equal(result.completeness, 0)
  assert.equal(result.actual, null)
  const offline = measure(empty, {
    ...execution,
    status: 'error',
    error: { step: 0, action: 'open', durationMs: 2, message: 'Browser unavailable' },
  })
  assert.equal(offline.status, 'unavailable')
  assert.equal(offline.success, null)
  assert.equal(offline.completeness, null)
})
