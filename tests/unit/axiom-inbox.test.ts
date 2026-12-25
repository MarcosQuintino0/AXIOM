import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'

import { draftFrom, Inbox, scopeOf, ticketOf } from '../../src/modules/axiom/inbox.js'

const folder = mkdtempSync(join(tmpdir(), 'axiom-inbox-'))
const open: Inbox[] = []
const inbox = (partition: string) => {
  const made = new Inbox(folder, partition)
  open.push(made)
  return made
}
after(() => {
  for (const item of open) item.dispose()
  rmSync(folder, { recursive: true, force: true })
})
const draft = (title: string) => ({
  title,
  description: 'd',
  criteria: ['c'],
  version: 'v1',
  tests: ['t'],
})

test('each product has its own numbered tickets, kept after a restart', () => {
  const a = inbox('a')
  const b = inbox('b')
  assert.equal(a.add(draft('one')), 'SIM-1')
  assert.equal(a.add(draft('two')), 'SIM-2')
  assert.equal(b.add(draft('other')), 'SIM-1')
  assert.deepEqual(
    a.list().map((item) => item.id),
    ['SIM-2', 'SIM-1'],
  )
  assert.equal(b.list().length, 1)
  assert.equal(inbox('a').list()[1]?.title, 'one')
  assert.equal(inbox('a').add(draft('three')), 'SIM-3')
})

test('closing keeps the history and never touches another product', () => {
  const a = inbox('c')
  const b = inbox('d')
  a.add(draft('mine'))
  b.add(draft('theirs'))
  for (const id of ['', 'SIM-', 'SIM-0', 'SIM-9', '1', 'SIM-1x', "SIM-1' OR 1=1"])
    assert.equal(a.close(id), false, id)
  assert.equal(a.close('SIM-1'), true)
  assert.equal(a.list()[0]?.closed, true)
  assert.equal(b.list()[0]?.closed, false)
})

test('the form is trimmed, bounded and needs a title', () => {
  assert.throws(() => draftFrom(new URLSearchParams()), /título/)
  assert.throws(() => draftFrom(new URLSearchParams({ title: '   ' })), /título/)
  const form = new URLSearchParams({
    title: ' ' + 't'.repeat(300),
    description: 'd'.repeat(5000),
    version: 'v'.repeat(200),
    criteria: ['', ' a ', 'a', 'x'.repeat(600), ...'bcdefghijklmn'].join('\r\n'),
  })
  for (let index = 0; index < 12; index++) form.append('test', 'grupo › caso ' + index)
  form.append('test', '')
  form.append('test', 'grupo › caso 0')
  const read = draftFrom(form)
  assert.equal(read.title.length, 200)
  assert.equal(read.description.length, 4000)
  assert.equal(read.version.length, 100)
  assert.equal(read.criteria.length, 12)
  assert.deepEqual(read.criteria.slice(0, 2), ['a', 'x'.repeat(500)])
  assert.equal(read.tests.length, 12)
  form.append('test', 'grupo › um a mais')
  assert.throws(() => draftFrom(form), /no máximo 12/)
})

test('a ticket and its scope carry only what was typed', () => {
  const arrival = { ...draft('one'), id: 'SIM-1', received: '', closed: false }
  assert.deepEqual(ticketOf(arrival), {
    id: 'SIM-1',
    title: 'one',
    description: 'd',
    acceptanceCriteria: ['c'],
  })
  assert.deepEqual(scopeOf(arrival), {
    id: 'SIM-1',
    version: 'v1',
    changes: [],
    coverage: [],
    probes: [],
    tests: ['t'],
  })
})

test('a damaged ticket does not hide the others', (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-damaged-'))
  const inbox = new Inbox(folder, 'a')
  const db = new DatabaseSync(join(folder, 'axiom.db'))
  context.after(() => {
    db.close()
    inbox.dispose()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const draft = { title: 'bom', description: '', criteria: [], version: '', tests: [] }
  inbox.add(draft)
  inbox.add(draft)
  db.exec("UPDATE arrivals SET body='{oops' WHERE number=1")
  assert.deepEqual(
    inbox.list().map((item) => item.title),
    ['bom', 'Chamado danificado'],
  )
})
