import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import type { CaptureMedia } from '../../src/modules/axiom/proofs/capture/model.js'
import { defaultSettings } from '../../src/modules/axiom/proofs/model.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { ProofVault } from '../../src/modules/axiom/proofs/vault.js'
import { digestOf } from '../../src/modules/axiom/proofs/vault-files.js'
import { completeOf, investigate, openProofs } from '../support/axiom-proofs.js'
import { until } from '../support/missions.js'

const DAY = 24 * 60 * 60 * 1000
const image = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('page')])
const trace = Buffer.from('{"steps":[]}')

type Moment = 'open' | 'perform' | 'finish'

/** A page that keeps one image and one trace, and calls `pause` at each moment. */
function pausedPage(pause: (moment: Moment, kind: string) => Promise<void>, fails = false) {
  const capture: BeginCapture = async (options) => {
    await pause('open', '')
    return {
      reader: options.reader,
      async perform(operations, work) {
        await pause('perform', operations[0]?.kind ?? '')
        if (fails) throw new Error('page closed')
        return work()
      },
      revisit: async () => {},
      async finish() {
        await pause('finish', '')
        const keep = (file: string, body: Buffer) => {
          writeFileSync(join(options.folder, file), body)
          return { file, bytes: body.length, sha256: digestOf(body) }
        }
        const media: CaptureMedia[] = [
          { kind: 'screenshot', mime: 'image/png', ...keep('tela.png', image) },
          { kind: 'trace', mime: 'application/json', ...keep('trace.json', trace) },
        ]
        const now = new Date().toISOString()
        const viewport = { width: 10, height: 10 }
        return { status: 'partial', gaps: [], started: now, ended: now, viewport, steps: [], media }
      },
    }
  }
  return capture
}

/** A page that stops once, at the chosen moment, until the test releases it. */
function heldPage(where: Moment, kind = '', fails = false) {
  const state = { armed: false, reached: false, release: () => {} }
  const capture = pausedPage(async (moment, found) => {
    if (!state.armed || moment !== where || (kind !== '' && kind !== found)) return
    state.armed = false
    state.reached = true
    await new Promise<void>((resolve) => (state.release = resolve))
  }, fails)
  return { capture, state }
}

/** A failure of ticket 4521 whose report was confirmed, which allows installing the correction. */
async function reported(desk: Missions): Promise<string> {
  const id = investigate(desk, '4521')
  await until(() => desk.attempt(id)?.question?.state === 'open')
  desk.answer(id, 'keep')
  await desk.idle()
  const report = desk.publication(id, 'report')
  assert.ok(report)
  assert.equal(desk.approve(report.id, report.digest, false).state, 'confirmed')
  return id
}

const held: { name: string; where: Moment; kind?: string; fails?: boolean; sent: number }[] = [
  { name: 'the page opens', where: 'open', sent: 0 },
  { name: 'the page sends the first action', where: 'perform', sent: 0 },
  { name: 'the page sends a later action', where: 'perform', kind: 'cancel-sale', sent: 1 },
  { name: 'the page fails and the engine goes on', where: 'perform', fails: true, sent: 0 },
]
for (const { name, where, kind, fails, sent: allowed } of held)
  test(`a correction installed while ${name} never receives a write`, async (t) => {
    const page = heldPage(where, kind, fails)
    const { desk, lab, sent } = openProofs(t, page.capture)
    const failed = await reported(desk)
    const before = sent.length

    page.state.armed = true
    const old = desk.start('4523-1', 1, desk.attempt(failed)?.team ?? assert.fail())
    await until(() => page.state.reached)
    assert.equal(desk.install(failed).version, '4.18.3')
    page.state.release()
    await desk.idle()

    assert.equal(sent.length - before, allowed)
    assert.deepEqual(lab.reader('A').salesBetween('0000-01-01', '9999-12-31'), [])
    const attempt = desk.attempt(old)
    assert.equal(attempt?.outcome, 'unknown')
    assert.equal(attempt.reason, 'environment-changed')
    assert.deepEqual(completeOf(desk, old, 'CT-01'), [])
    const parts = desk.proofs?.of(old) ?? []
    assert.equal(parts.length, allowed)
    for (const part of parts) assert.match(part.gaps.join(), /versão instalada mudou/)
  })

test('a correction installed while the page closes leaves no complete proof', async (t) => {
  const page = heldPage('finish')
  const { desk, lab } = openProofs(t, page.capture)
  page.state.armed = true
  const id = investigate(desk, '4528')
  await until(() => page.state.reached)
  lab.install('B', '4.18.3')
  page.state.release()
  await desk.idle()
  assert.equal(desk.attempt(id)?.reason, 'environment-changed')
  const states = desk.proofs?.of(id).map((proof) => proof.state)
  assert.deepEqual(states, ['interrupted'])
})

test('changed evidence of the mission withdraws the proof and refuses its files', async (t) => {
  const { desk, folder } = openProofs(
    t,
    pausedPage(async () => {}),
  )
  const id = investigate(desk, '4527')
  await desk.idle()
  const [changed] = completeOf(desk, id, 'CT-01')
  const [other] = completeOf(desk, id, 'CT-02')
  assert.ok(changed?.media[0] && other?.media[0])
  assert.deepEqual(desk.proofs?.damaged(id), [])

  const db = new DatabaseSync(join(folder, 'missions.db'))
  const update = `UPDATE results SET evidence=json_set(evidence,'$.observed','outro')
    WHERE attempt=? AND caseId='CT-01'`
  assert.equal(db.prepare(update).run(id).changes, 1)
  db.close()

  assert.deepEqual(completeOf(desk, id, 'CT-01'), [])
  assert.deepEqual(desk.proofs.damaged(id), ['CT-01'])
  for (const media of changed.media) {
    const opened = desk.proofs.open(id, media.id)
    assert.equal(opened.state, 'damaged')
    assert.match('reason' in opened ? opened.reason : '', /registro deste teste mudou/)
  }
  assert.equal(desk.proofs.open(id, other.media[0].id).state, 'available')
})

const statesOf = (desk: Missions, id: string, caseId: string) =>
  completeOf(desk, id, caseId)[0]?.media.map((media) => [media.kind, media.state])

test('deleting video and images keeps the technical record readable', async (t) => {
  const { desk } = openProofs(
    t,
    pausedPage(async () => {}),
  )
  const id = investigate(desk, '4528')
  await desk.idle()
  assert.equal(desk.proofs?.discard(id), image.length)
  const kept = [
    ['screenshot', 'removed'],
    ['trace', 'available'],
  ]
  assert.deepEqual(statesOf(desk, id, 'CT-01'), kept)
  assert.equal(desk.proofs.discard(id), 0)
  const record = completeOf(desk, id, 'CT-01')[0]?.media[1]
  assert.equal(desk.proofs.open(id, record?.id ?? '').state, 'available')
})

test('approved cases without video and images keep the technical record', async (t) => {
  const { desk } = openProofs(
    t,
    pausedPage(async () => {}),
  )
  desk.proofs?.configure({ ...defaultSettings, keepPassed: false })
  const id = investigate(desk, '4528')
  await desk.idle()
  assert.deepEqual(statesOf(desk, id, 'CT-01'), [['trace', 'available']])
})

/** A vault with one image and one trace, whose clock the test moves. */
function oneProof(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-geracao-'))
  const state = { now: Date.parse('2026-12-26T10:00:00.000Z') }
  const start = () =>
    new ProofVault({
      ...{ folder, product: 'mercado-demo', clock: () => state.now },
      recorded: () => 'digest-1',
    })
  const time = new Date(state.now).toISOString()
  const file = (kind: 'screenshot' | 'trace', body: Buffer) => ({
    info: {
      kind,
      mime: kind === 'trace' ? ('application/json' as const) : ('image/png' as const),
      label: kind,
      ...{ bytes: body.length, sha256: digestOf(body), width: 0, height: 0, step: 0 },
    },
    body,
  })
  const vault = start()
  vault.save({
    proof: {
      ...{ attempt: '1', caseId: 'CT-01', role: 'executor', round: 1, ticketNumber: '4521' },
      ...{ version: '4.18.2', base: 'A', generation: 1, title: '', agent: '', caution: '' },
      ...{ state: 'complete', status: 'failed', subject: '', expected: '', observed: '' },
      ...{ evidenceDigest: 'digest-1', started: time, ended: time },
      ...{ preparation: [], steps: [], gaps: [] },
    },
    media: [file('screenshot', image), file('trace', trace)],
  })
  vault.close()
  const opened: ProofVault[] = []
  t.after(() => {
    for (const item of opened) item.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  return {
    folder: join(folder, 'proofs'),
    state,
    open() {
      const item = start()
      opened.push(item)
      return item
    },
  }
}

test('the end of the retention keeps the technical record', (t) => {
  const bench = oneProof(t)
  bench.state.now += 31 * DAY
  const [picture, record] = bench.open().of('1')[0]?.media ?? []
  assert.equal(picture?.state, 'expired')
  assert.equal(record?.state, 'available')
  assert.equal(readdirSync(join(bench.folder, 'media')).length, 1)
})

test('a vault made before this rule also keeps its technical records', (t) => {
  const bench = oneProof(t)
  const db = new DatabaseSync(join(bench.folder, 'proofs.db'))
  db.exec(`CREATE TABLE old(id TEXT PRIMARY KEY, proof TEXT, attempt TEXT, bytes INTEGER, state TEXT);
    INSERT INTO old SELECT id,proof,attempt,bytes,state FROM media;
    DROP TABLE media; ALTER TABLE old RENAME TO media`)
  db.close()
  const vault = bench.open()
  assert.equal(vault.discard('1'), image.length)
  assert.deepEqual(
    vault.of('1')[0]?.media.map((media) => media.state),
    ['removed', 'available'],
  )
})
