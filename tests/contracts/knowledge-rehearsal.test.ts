import assert from 'node:assert/strict'
import {
  appendFileSync,
  copyFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import {
  assertSanitizedFailure,
  baseItems,
  grant,
  onlyStore,
  parseRehearsal,
  rehearsalWorkspace,
  rehearse,
  saveJson,
  sha256,
  storeIn,
  storeState,
  temporary,
  today,
} from '../support/knowledge-rehearsal.js'

const files = ['scope.json', 'request.json']

async function runBatch<T>(inputs: T[], invoke: (input: T) => ReturnType<typeof rehearse>) {
  const results = []
  for (let start = 0; start < inputs.length; start += 4) {
    results.push(...(await Promise.all(inputs.slice(start, start + 4).map(invoke))))
  }
  return results
}

test('a rehearsal reports unchanged items and per-side counts without writing to either store', async (t) => {
  const ws = rehearsalWorkspace(t)
  const before = storeState(ws.live, ws.copy)
  const [first, second] = await Promise.all([
    rehearse(ws.live, ...files),
    rehearse(ws.live, ...files),
  ])
  assert.equal(first.stdout, second.stdout)
  assert.deepEqual(parseRehearsal(first), {
    rehearsal: true,
    copyRevision: 1,
    currentRevision: readKnowledge(ws.live, today).revision,
    matched: ws.matches('commission', 'derived', 'old'),
    currentOnly: 2,
    copyOnly: 1,
  })
  for (const secret of [...ws.secrets, '"promo"', '"refund"', '"fee"'])
    assert.ok(!first.stdout.includes(secret), 'Output exposed ' + secret)
  assert.deepEqual(storeState(ws.live, ws.copy), before)
})

test('current revocations and narrowed grants remove old material and its derived chain', async (t) => {
  const revoked = rehearsalWorkspace(t)
  ingestKnowledge(revoked.live, today, { items: [], revoked: ['legacy'] })
  const narrowed = rehearsalWorkspace(t)
  const narrow: KnowledgeScope = { ...today, sources: ['manual'] }
  saveJson(narrowed.live, 'scope.json', narrow)
  // A grant stored with the backup must never widen the live grant.
  saveJson(narrowed.copy, 'scope.json', today)
  saveJson(narrowed.copy, 'request.json', narrowed.request())
  const cases = [
    { ws: revoked, scope: today },
    { ws: narrowed, scope: narrow },
  ]
  const outcomes = await runBatch(cases, ({ ws }) => rehearse(ws.live, ...files))
  cases.forEach(({ ws, scope }, index) => {
    const outcome = outcomes[index]
    assert.ok(outcome)
    assert.deepEqual(parseRehearsal(outcome), {
      rehearsal: true,
      copyRevision: 1,
      currentRevision: readKnowledge(ws.live, scope).revision,
      matched: ws.matches('commission'),
      currentOnly: 2,
      copyOnly: 1,
    })
    for (const secret of ['"old"', '"derived"', 'legacy'])
      assert.ok(!outcome.stdout.includes(secret))
  })
})

test('stale or removed live sources never lend authority to matching backup material', async (t) => {
  const changes = [{ unavailable: ['legacy'] }, { removed: ['legacy'] }]
  const spaces = changes.map((change) => {
    const ws = rehearsalWorkspace(t)
    ingestKnowledge(ws.live, today, { items: [], ...change })
    return ws
  })
  const outcomes = await Promise.all(spaces.map((ws) => rehearse(ws.live, ...files)))
  spaces.forEach((ws, index) => {
    const outcome = outcomes[index]
    assert.ok(outcome)
    assert.deepEqual(parseRehearsal(outcome), {
      rehearsal: true,
      copyRevision: 1,
      currentRevision: readKnowledge(ws.live, today).revision,
      matched: ws.matches('commission'),
      currentOnly: 2,
      copyOnly: 3,
    })
  })
})

test('invalid requests, unsafe paths and blind missions fail closed without private details', async (t) => {
  const ws = rehearsalWorkspace(t)
  const hash = sha256(ws.copyStore)
  const { sha256: _hash, ...withoutHash } = ws.request()
  const requests: Record<string, unknown> = {
    blind: ws.request({ blind: true }),
    unauthorized: ws.request({ authorized: false }),
    textual: ws.request({ authorized: 'true' }),
    widened: ws.request({ sources: ['legacy', 'manual', 'other'] }),
    approval: ws.request({ approve: true }),
    unhashed: withoutHash,
    uppercase: ws.request({ sha256: hash.toUpperCase() }),
    mismatch: ws.request({ sha256: '0'.repeat(64) }),
    relative: ws.request({ copyRoot: 'backup' }),
    same: ws.request({ copyRoot: ws.live }),
    absent: ws.request({ copyRoot: join(ws.copy, 'absent') }),
    list: [ws.request()],
  }
  for (const [name, body] of Object.entries(requests)) saveJson(ws.live, name + '.json', body)
  saveJson(ws.live, 'blind-scope.json', { ...today, blind: true })
  writeFileSync(join(ws.live, 'request.txt'), JSON.stringify(ws.request()))
  const calls = [
    ...Object.keys(requests).map((name) => ['scope.json', name + '.json']),
    ['blind-scope.json', 'request.json'],
    ['missing-private-scope.json', 'request.json'],
    ['scope.json', '../request.json'],
    ['scope.json', join(ws.live, 'request.json')],
    ['scope.json', '.qa/request.json'],
    ['scope.json', 'request.txt'],
    ['scope.json', 'missing.json'],
    ['scope.json', 'request.json', 'extra'],
    ['scope.json'],
  ]
  const before = storeState(ws.live, ws.copy)
  const outcomes = await runBatch(calls, (args) => rehearse(ws.live, ...args))
  outcomes.forEach((outcome, index) =>
    assertSanitizedFailure(outcome, [...ws.secrets, hash], String(calls[index])),
  )
  assert.deepEqual(storeState(ws.live, ws.copy), before)
})

function foreignStore(t: TestContext, scope: KnowledgeScope, version = 'A') {
  const root = temporary(t)
  ingestKnowledge(root, scope, { items: baseItems(version) })
  return storeIn(root, onlyStore(root))
}

type Workspace = ReturnType<typeof rehearsalWorkspace>

function nestedCopy(ws: Workspace) {
  const nested = join(ws.live, 'nested')
  const file = storeIn(nested, ws.name)
  mkdirSync(dirname(file), { recursive: true })
  copyFileSync(ws.copyStore, file)
  ws.ask({ copyRoot: nested })
}

function walMode(ws: Workspace) {
  const db = new DatabaseSync(ws.copyStore)
  try {
    assert.equal(db.prepare('PRAGMA journal_mode=wal').get()?.journal_mode, 'wal')
  } finally {
    db.close()
  }
  ws.ask()
}

test('the grant cannot restore a source revoked only in the private copy', async (t) => {
  const ws = rehearsalWorkspace(t)
  const revision = ingestKnowledge(ws.copy, today, { items: [], revoked: ['legacy'] })
  ws.ask()
  const before = storeState(ws.live, ws.copy)
  assert.deepEqual(parseRehearsal(await rehearse(ws.live, ...files)), {
    rehearsal: true,
    currentRevision: readKnowledge(ws.live, today).revision,
    copyRevision: revision.revision,
    matched: ws.matches('commission'),
    currentOnly: 2,
    copyOnly: 1,
  })
  assert.deepEqual(storeState(ws.live, ws.copy), before)
})

test('multi-block copy hashing preserves the projection and file timestamps', async (t) => {
  const ws = rehearsalWorkspace(t)
  const db = new DatabaseSync(ws.copyStore)
  try {
    db.exec('CREATE TABLE unrelated AS SELECT zeroblob(1100000) AS padding')
  } finally {
    db.close()
  }
  ws.ask()
  const before = storeState(ws.live, ws.copy)
  const result = parseRehearsal(await rehearse(ws.live, ...files))
  assert.deepEqual(result.matched, ws.matches('commission', 'derived', 'old'))
  assert.deepEqual(storeState(ws.live, ws.copy), before)
})

function damagedBackups(t: TestContext): Record<string, (ws: Workspace) => void> {
  const replace = (source: string) => (ws: Workspace) => {
    copyFileSync(source, ws.copyStore)
    ws.ask()
  }
  return {
    nestedCopy,
    walMode,
    liveDamaged: (ws) => writeFileSync(ws.liveStore, 'incomplete'),
    extraBytes: (ws) => {
      appendFileSync(ws.copyStore, 'unexpected')
      ws.ask()
    },
    truncated: (ws) => {
      const bytes = readFileSync(ws.copyStore)
      writeFileSync(ws.copyStore, bytes.subarray(0, Math.floor(bytes.length / 2)))
      ws.ask()
    },
    incomplete: (ws) => {
      const db = new DatabaseSync(ws.copyStore)
      db.exec('DELETE FROM history')
      db.close()
      ws.ask()
    },
    journal: (ws) => writeFileSync(ws.copyStore + '-journal', 'pending'),
    wal: (ws) => writeFileSync(ws.copyStore + '-wal', 'pending'),
    liveWal: (ws) => writeFileSync(ws.liveStore + '-wal', 'pending'),
    liveAbsent: (ws) => rmSync(ws.liveStore),
    alias: (ws) => {
      const alias = temporary(t)
      mkdirSync(dirname(storeIn(alias, ws.name)), { recursive: true })
      linkSync(ws.liveStore, storeIn(alias, ws.name))
      ws.ask({ copyRoot: alias, sha256: sha256(ws.liveStore) })
    },
    product: replace(foreignStore(t, { ...grant, product: 'other' })),
    version: replace(foreignStore(t, { ...grant, version: 'B' }, 'B')),
    later: replace(foreignStore(t, { ...grant, asOf: '2026-04-03' })),
  }
}

test('damaged, pending, aliased, foreign or later backups are rejected', async (t) => {
  const cases = Object.entries(damagedBackups(t)).map(([label, damage]) => {
    const ws = rehearsalWorkspace(t)
    damage(ws)
    return { label, ws, before: storeState(ws.live, ws.copy) }
  })
  const outcomes = await runBatch(cases, ({ ws }) => rehearse(ws.live, ...files))
  cases.forEach(({ label, ws, before }, index) => {
    const outcome = outcomes[index]
    assert.ok(outcome)
    assertSanitizedFailure(outcome, ws.secrets, label)
    assert.deepEqual(storeState(ws.live, ws.copy), before, label)
  })
  // Control: the same backup is accepted once the pending journal is gone.
  const pending = cases.find(({ label }) => label === 'journal')
  assert.ok(pending)
  rmSync(pending.ws.copyStore + '-journal')
  const result = parseRehearsal(await rehearse(pending.ws.live, ...files))
  assert.deepEqual(result.matched, pending.ws.matches('commission', 'derived', 'old'))
})
