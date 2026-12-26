import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import { Refusal } from '../../src/modules/axiom/missions/model.js'
import { defaultSettings, type ProofRun } from '../../src/modules/axiom/proofs/model.js'
import { protect } from '../../src/modules/axiom/proofs/protect.js'
import { type ProofDraft, ProofVault } from '../../src/modules/axiom/proofs/vault.js'
import { digestOf, readClaimed } from '../../src/modules/axiom/proofs/vault-files.js'

const DAY = 24 * 60 * 60 * 1000
const png = (text = 'one', size = 0) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(text), Buffer.alloc(size)])

function sample(changes: Partial<ProofDraft['proof']> = {}, bodies = [png()]): ProofDraft {
  return {
    proof: {
      ...{ attempt: '4521-1-1', caseId: 'CT-01', role: 'executor', round: 1 },
      ...{ ticketNumber: '4521', version: '4.18.2', base: 'A', generation: 1 },
      ...{ title: 'Estorno', agent: 'Executor 1', state: 'complete', status: 'failed' },
      ...{ subject: 'Venda V-104', expected: 'um', observed: 'dois', caution: '' },
      evidenceDigest: 'digest-1',
      started: '2026-12-26T10:00:00.000Z',
      ended: '2026-12-26T10:00:05.000Z',
      ...{ preparation: [], steps: [], gaps: [] },
      ...changes,
    },
    media: bodies.map((body) => ({
      info: {
        ...{ kind: 'screenshot', mime: 'image/png', label: 'Depois' },
        ...{ bytes: body.length, sha256: digestOf(body), width: 10, height: 10, step: 1 },
      },
      body,
    })),
  }
}

/** A vault in a temporary folder with a clock and results that the test controls. */
function open(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-vault-'))
  const state = { now: Date.parse('2026-12-26T10:00:05.000Z') }
  const results = new Map<string, string>()
  const key = (run: ProofRun) => [run.attempt, run.caseId, run.role, run.round].join('|')
  const start = (product = 'mercado-demo') =>
    new ProofVault({
      ...{ folder, product, clock: () => state.now },
      recorded: (run) => results.get(key(run)),
    })
  let vault = start()
  t.after(() => {
    vault.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  return {
    folder: join(folder, 'proofs'),
    state,
    start,
    get vault() {
      return vault
    },
    /** Keep a proof whose result the mission recorded. */
    keep(draft: ProofDraft) {
      results.set(key(draft.proof), draft.proof.evidenceDigest)
      vault.save(draft)
      return vault.of(draft.proof.attempt).at(-1)
    },
    restart() {
      vault.close()
      vault = start()
    },
  }
}

test('a proof appears only when the mission recorded the same evidence', (t) => {
  const { vault } = open(t)
  vault.save(sample())
  assert.deepEqual(vault.of('4521-1-1'), [])
})

test('media is read back only through the attempt that owns it', (t) => {
  const bench = open(t)
  const media = bench.keep(sample())?.media[0]
  assert.ok(media)

  const opened = bench.vault.open('4521-1-1', media.id)
  assert.equal(opened.state, 'available')
  assert.deepEqual(opened.state === 'available' && opened.body, png())
  assert.equal(bench.vault.open('4521-1-2', media.id).state, 'missing')
  for (const id of ['../proofs.db', '', media.id.toUpperCase() + '0', '0'.repeat(32)])
    assert.equal(bench.vault.open('4521-1-1', id).state, 'missing', id)
})

test('a changed file is refused and stays marked as damaged', (t) => {
  const bench = open(t)
  const media = bench.keep(sample())?.media[0]
  assert.ok(media)
  writeFileSync(join(bench.folder, 'media', media.id), png('two'))

  assert.equal(bench.vault.open('4521-1-1', media.id).state, 'damaged')
  assert.equal(bench.vault.of('4521-1-1')[0]?.media[0]?.state, 'damaged')
})

test('a changed record supports nothing and is reported', (t) => {
  const bench = open(t)
  bench.keep(sample())
  const db = new DatabaseSync(join(bench.folder, 'proofs.db'))
  db.exec(`UPDATE proofs SET body=replace(body,'dois','um')`)
  db.close()

  assert.deepEqual(bench.vault.of('4521-1-1'), [])
  assert.deepEqual(bench.vault.damaged('4521-1-1'), ['CT-01'])
})

test('retention deletes the bytes and keeps the explanation', (t) => {
  const bench = open(t)
  const media = bench.keep(sample())?.media[0]
  assert.ok(media)
  bench.state.now += 30 * DAY - 1
  assert.equal(bench.vault.open('4521-1-1', media.id).state, 'available')

  bench.state.now += 1
  const expired = bench.vault.open('4521-1-1', media.id)
  assert.equal(expired.state, 'expired')
  assert.match('reason' in expired ? expired.reason : '', /prazo/)
  assert.deepEqual(readdirSync(join(bench.folder, 'media')), [])
  assert.equal(bench.vault.usage().files, 0)
  assert.equal(bench.vault.of('4521-1-1')[0]?.observed, 'dois')
})

test('a shorter retention applies at once and a longer one brings nothing back', (t) => {
  const bench = open(t)
  const media = bench.keep(sample())?.media[0]
  assert.ok(media)
  bench.state.now += 2 * DAY
  bench.vault.configure({ ...defaultSettings, retentionDays: 1 })
  bench.vault.configure({ ...defaultSettings, retentionDays: 365 })
  assert.equal(bench.vault.open('4521-1-1', media.id).state, 'expired')
})

test('what does not fit is left out with a reason and older media stays', (t) => {
  const bench = open(t)
  bench.vault.configure({ ...defaultSettings, limitMegabytes: 50 })
  const big = 26 * 1024 * 1024
  const first = bench.keep(sample({}, [png('a', big)]))
  const next = { round: 2, evidenceDigest: 'digest-2' }
  const second = bench.keep(sample(next, [png('b', big), png('small')]))

  assert.equal(second?.media.length, 1)
  assert.match(second.gaps.join(), /limite de espaço.*: 1\./)
  assert.equal(bench.vault.open('4521-1-1', first?.media[0]?.id ?? '').state, 'available')
  const { bytes, limitBytes } = bench.vault.usage()
  assert.ok(bytes <= limitBytes)
})

test('the same evidence is kept once after a restart, and other evidence replaces it', (t) => {
  const bench = open(t)
  const first = bench.keep(sample())
  bench.restart()
  assert.equal(bench.keep(sample())?.id, first?.id)
  assert.equal(bench.vault.of('4521-1-1').length, 1)

  const other = bench.keep(sample({ evidenceDigest: 'digest-2' }))
  assert.notEqual(other?.id, first?.id)
  assert.equal(bench.vault.of('4521-1-1').length, 1)
  assert.equal(readdirSync(join(bench.folder, 'media')).length, 1)
})

test('a restart deletes captures without an end and files that no proof knows', (t) => {
  const bench = open(t)
  bench.keep(sample())
  writeFileSync(join(bench.vault.stage(), 'video.webm'), 'half')
  writeFileSync(join(bench.folder, 'media', 'f'.repeat(32)), 'lost')
  bench.restart()
  assert.deepEqual(readdirSync(join(bench.folder, 'staging')), [])
  assert.equal(readdirSync(join(bench.folder, 'media')).length, 1)
})

test('preferences survive a restart and invalid ones change nothing', (t) => {
  const bench = open(t)
  assert.deepEqual(bench.vault.settings(), defaultSettings)
  const chosen = { ...defaultSettings, video: false, retentionDays: 7 }
  bench.vault.configure(chosen)
  bench.restart()
  assert.deepEqual(bench.vault.settings(), chosen)
  for (const bad of [{ retentionDays: 0 }, { retentionDays: 1.5 }, { limitMegabytes: 49 }])
    assert.throws(() => bench.vault.configure({ ...chosen, ...bad }), Refusal)
  assert.throws(() => bench.vault.configure({ ...chosen, limitMegabytes: Number.NaN }), Refusal)
  assert.deepEqual(bench.vault.settings(), chosen)
})

test('a vault refuses another product', (t) => {
  const bench = open(t)
  assert.throws(() => bench.start('other'), /another product/)
})

test('a person deletes the media of one attempt only', (t) => {
  const bench = open(t)
  bench.keep(sample())
  const other = bench.keep(sample({ attempt: '4521-1-2' }))
  assert.equal(bench.vault.discard('4521-1-1'), png().length)
  assert.equal(bench.vault.of('4521-1-1')[0]?.media[0]?.state, 'removed')
  assert.equal(other?.media[0]?.state, 'available')
  assert.equal(bench.vault.usage().files, 1)
})

test('a note is protected, limited and never changes the proof', (t) => {
  const bench = open(t)
  const proof = bench.keep(sample())
  assert.ok(proof)
  const noted = bench.vault.annotate('4521-1-1', proof.id, ' Ver com ana@exemplo.com ')
  assert.deepEqual(
    noted.notes.map((note) => note.text),
    ['Ver com [dado oculto]'],
  )
  assert.deepEqual({ ...noted, notes: [] }, proof)
  assert.throws(() => bench.vault.annotate('4521-1-1', proof.id, '  '), Refusal)
  assert.throws(() => bench.vault.annotate('4521-1-2', proof.id, 'ok'), Refusal)
})

test('derived documents have a digest and a closed form of key', (t) => {
  const bench = open(t)
  bench.vault.keep('impact', '4521-1-1', '{"a":1}')
  bench.vault.keep('impact', '4521-1-1', '{"a":2}')
  bench.restart()
  assert.equal(bench.vault.recall('impact', '4521-1-1'), '{"a":2}')
  assert.equal(bench.vault.recall('deliveries', '4521-1-1'), undefined)
  assert.deepEqual(bench.vault.keys('impact'), ['4521-1-1'])
  assert.throws(() => bench.vault.keep('impact', '../x', ''), /key/)
  assert.throws(() => bench.vault.keep('impact', 'big', 'x'.repeat(2_100_000)), Refusal)

  const db = new DatabaseSync(join(bench.folder, 'documents.db'))
  db.exec(`UPDATE documents SET body='{"a":3}'`)
  db.close()
  assert.throws(() => bench.vault.recall('impact', '4521-1-1'), Refusal)
})

test('a recorded file is accepted only when it is exactly what the report says', (t) => {
  const bench = open(t)
  const folder = bench.vault.stage()
  const body = png()
  writeFileSync(join(folder, 'tela.png'), body)
  const claim = {
    file: 'tela.png',
    mime: 'image/png',
    bytes: body.length,
    sha256: digestOf(body),
  } as const
  assert.deepEqual(readClaimed(folder, claim), readFileSync(join(folder, 'tela.png')))
  const wrong = [
    { bytes: 1 },
    { sha256: digestOf('x') },
    { mime: 'video/webm' as const },
    { file: '../tela.png' },
    { file: 'other.png' },
  ]
  for (const change of wrong)
    assert.equal(readClaimed(folder, { ...claim, ...change }), undefined, JSON.stringify(change))
})

test('protection hides credentials, personal data and folders but keeps catalog data', () => {
  const secrets = [
    'Bearer abcdef123456',
    'senha: segredo1',
    'token=abc123456',
    'ana@exemplo.com',
    '123.456.789-09',
    '4111 1111 1111 1111',
    'C:\\Users\\ana\\nota.txt',
    '/home/ana/nota',
  ]
  for (const secret of secrets) {
    const safe = protect(`Nota ${secret} fim`)
    assert.match(safe, /\[dado oculto\]/, secret)
    assert.doesNotMatch(safe, /abcdef|segredo1|abc123|ana|456|1111/, secret)
  }
  for (const allowed of [
    'Telefone (11) 4000-1234 ramal 27',
    'Atenção: não dobrar a embalagem às 14h',
    'solicitação em 2026-12-26T10:00:00.000Z e crédito em 2026-12-26T10:00:01.000Z',
    'Solicitação de estorno E-41 de R$ 150 registrada.',
  ])
    assert.equal(protect(allowed), allowed)
})
