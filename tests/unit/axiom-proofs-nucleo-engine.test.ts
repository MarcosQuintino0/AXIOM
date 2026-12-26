import assert from 'node:assert/strict'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { teamOf } from '../../src/modules/axiom/missions/team.js'
import type { CaptureOptions } from '../../src/modules/axiom/proofs/capture/model.js'
import { defaultSettings } from '../../src/modules/axiom/proofs/model.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { digestOf } from '../../src/modules/axiom/proofs/vault-files.js'
import { completeOf, investigate, openProofs } from '../support/axiom-proofs.js'
import { begin, bench, defect, until, view } from '../support/missions.js'

const image = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('page')])

/** A page without a browser, which may fail before or after sending the batch. */
function fakePage(failure?: 'before' | 'after' | 'finish') {
  const opened: CaptureOptions[] = []
  const begin: BeginCapture = async (options) => {
    opened.push(options)
    return {
      reader: options.reader,
      async perform(_operations, work) {
        if (failure === 'before') throw new Error('page closed')
        const receipts = await work()
        if (failure === 'after') throw new Error('page closed')
        return receipts
      },
      revisit: async () => {},
      async finish() {
        if (failure === 'finish') throw new Error('page closed')
        writeFileSync(join(options.folder, 'tela.png'), image)
        const now = new Date().toISOString()
        return {
          ...{ status: 'partial', gaps: [], started: now, ended: now, steps: [] },
          viewport: { width: 10, height: 10 },
          media: [
            {
              ...{ kind: 'screenshot', file: 'tela.png', mime: 'image/png' },
              ...{ bytes: image.length, sha256: digestOf(image), width: 10, height: 10 },
            },
          ],
        }
      },
    }
  }
  return { begin, opened }
}

test('without the option nothing is recorded', async (t) => {
  const { missions } = await bench(t)
  begin(missions)
  await missions.idle()
  assert.equal(missions.proofs, undefined)
})

test('every result has a proof with the same digest and records read back', async (t) => {
  const { desk, sent } = openProofs(t)
  const id = investigate(desk, '4521', teamOf('moderate'))
  await until(() => desk.attempt(id)?.question?.state === 'open')
  desk.answer(id, 'decide')
  await desk.idle()

  const attempt = desk.attempt(id)
  assert.ok(attempt)
  const results = attempt.cases.flatMap((item) => item.results)
  const proofs = desk.proofs?.of(id) ?? []
  assert.deepEqual(
    proofs.map((proof) => proof.evidenceDigest).sort(),
    results.map((result) => result.digest).sort(),
  )
  assert.ok(proofs.some((proof) => proof.role === 'reviewer'))
  assert.equal(new Set(sent.map((operation) => operation.key)).size, sent.length)

  const [first] = completeOf(desk, id, 'CT-06')
  const cancel = first?.steps.find((step) => step.kind === 'cancel-sale')
  assert.equal(cancel?.requests, 2)
  assert.equal(cancel.before[0]?.state, 'paid')
  assert.deepEqual(cancel.before[0].refunds, [])
  assert.equal(cancel.after[0]?.state, 'cancelled')
  assert.equal(cancel.after[0].refunds.length, 2)
  assert.match(first?.preparation[0] ?? '', /V-\d+, só para este teste/)
})

test('a repeated failure points to the original, which stays as it was', async (t) => {
  const { desk } = openProofs(t)
  const id = investigate(desk, '4527')
  await desk.idle()
  const [original, repetition] = completeOf(desk, id, 'CT-02')
  assert.ok(original && repetition)
  assert.equal(original.status, 'failed')
  assert.equal(original.reproduces, '')
  assert.equal(repetition.reproduces, original.id)
  assert.notEqual(repetition.subject, original.subject)
  assert.ok(repetition.steps.some((step) => step.kind === 'search' && step.origin === 'read'))
  assert.equal(completeOf(desk, id, 'CT-01')[0]?.reproduces, '')
})

test('a lost answer keeps the interrupted part and never sends it again', async (t) => {
  const { desk, sent } = openProofs(t)
  const id = investigate(desk, '4523')
  await desk.idle()
  const proofs = desk.proofs?.of(id) ?? []
  assert.deepEqual(
    proofs.map((proof) => proof.state),
    ['interrupted', 'complete'],
  )
  const [lost, complete] = proofs
  assert.equal(lost?.status, 'unknown')
  assert.equal(lost.steps.at(-1)?.after[0]?.state, 'cancelled')
  assert.deepEqual(
    complete?.steps.map((step) => step.origin),
    ['recovered', 'recovered'],
  )
  assert.match(complete.gaps.join(), /só lidos e não reenviados: 2/)
  assert.equal(sent.filter((operation) => operation.kind === 'cancel-sale').length, 1)
})

test('a session lost between the recording and the result keeps the first recording', async (t) => {
  const page = fakePage()
  let drop = () => {}
  const { desk, sent } = openProofs(t, async (options) => {
    const session = await page.begin(options)
    return {
      ...session,
      async finish(result) {
        drop()
        drop = () => {}
        return session.finish(result)
      },
    }
  })
  const id = investigate(desk, '4528')
  drop = () => desk.drop(id)
  await desk.idle()

  assert.equal(desk.attempt(id)?.outcome, 'passed')
  assert.equal(page.opened.length, 1)
  const proofs = desk.proofs?.of(id) ?? []
  assert.equal(proofs.length, 1)
  assert.equal(proofs[0]?.media.length, 1)
  assert.ok(proofs[0].steps.every((step) => step.origin === 'performed'))
  assert.equal(sent.length, 2)
})

test('a restarted panel finishes the attempt without sending anything twice', async (t) => {
  const page = fakePage()
  const { desk, start, sent } = openProofs(t, page.begin)
  const id = investigate(desk, '4527')
  await until(() => page.opened.length === 1)
  await desk.close()
  const again = start()
  await again.desk.idle()
  assert.equal(again.desk.attempt(id)?.outcome, 'failed')
  assert.equal(completeOf(again.desk, id, 'CT-01').length, 1)
  assert.equal(completeOf(again.desk, id, 'CT-02').length, 2)
  const keys = [...sent, ...again.sent].map((operation) => operation.key)
  assert.equal(new Set(keys).size, keys.length)
})

for (const failure of ['before', 'after', 'finish'] as const)
  test(`a page that fails ${failure} never changes the test`, async (t) => {
    const page = fakePage(failure)
    const { desk, sent, folder } = openProofs(t, page.begin)
    const id = investigate(desk, '4528')
    await desk.idle()
    assert.equal(desk.attempt(id)?.outcome, 'passed')
    assert.equal(sent.length, 2)
    const [proof] = completeOf(desk, id, 'CT-01')
    assert.equal(proof?.status, 'passed')
    assert.match(proof.gaps.join(), /A tela falhou em uma ação|A gravação da tela falhou/)
    assert.deepEqual(readdirSync(join(folder, 'proofs', 'staging')), [])
  })

test('a page that does not open is a gap and not an error', async (t) => {
  const { desk } = openProofs(t, () => Promise.reject(new Error('no browser')))
  const id = investigate(desk, '4528')
  await desk.idle()
  assert.equal(desk.attempt(id)?.outcome, 'passed')
  assert.match(completeOf(desk, id, 'CT-01')[0]?.gaps.join() ?? '', /não abriu/)
})

test('preferences decide what is recorded and kept', async (t) => {
  const page = fakePage()
  const { desk } = openProofs(t, page.begin)
  const { proofs } = desk
  assert.ok(proofs)
  proofs.configure({ ...defaultSettings, keepPassed: false, recordReproduction: false })
  const id = investigate(desk, '4527')
  await desk.idle()
  const [passed] = completeOf(desk, id, 'CT-01')
  assert.deepEqual(passed?.media, [])
  assert.match(passed?.gaps.join() ?? '', /aprovados não são guardados/)
  const [original, repetition] = completeOf(desk, id, 'CT-02')
  assert.equal(original?.media.length, 1)
  assert.equal(repetition?.media.length, 0)
  assert.match(repetition?.gaps.join() ?? '', /repetição da falha não é gravada/)
  assert.equal(page.opened.length, 2)

  proofs.configure({ ...defaultSettings, images: false, video: false, apiLog: false })
  const other = investigate(desk, '4528')
  await desk.idle()
  assert.equal(page.opened.length, 2)
  assert.equal(completeOf(desk, other, 'CT-01').length, 1)
})

test('the page is told when an execution repeats a failure', async (t) => {
  const page = fakePage()
  const { desk } = openProofs(t, page.begin)
  investigate(desk, '4527')
  await desk.idle()
  assert.deepEqual(
    page.opened.map((options) => options.purpose),
    ['check', 'check', 'reproduction'],
  )
})

test('a version installed during the execution leaves no valid proof', async (t) => {
  const page = fakePage()
  const { desk, lab } = openProofs(t, async (options) => {
    const session = await page.begin(options)
    return {
      ...session,
      async perform(operations, work) {
        const receipts = await work()
        if (operations[0]?.kind === 'send-receipt') lab.install('B', '4.18.3')
        return receipts
      },
    }
  })
  const id = investigate(desk, '4528')
  assert.equal(desk.attempt(id)?.base, 'B')
  await desk.idle()
  assert.equal(desk.attempt(id)?.reason, 'environment-changed')
  const proofs = desk.proofs?.of(id) ?? []
  assert.deepEqual(
    proofs.map((proof) => proof.state),
    ['interrupted'],
  )
  assert.match(proofs[0]?.gaps.join() ?? '', /versão instalada mudou/)
})

test('a dropped session leaves no complete proof without a result', async (t) => {
  const { missions, lab } = await bench(t, {
    cases: [{ id: 'CT-1', fails: defect }],
    proofs: { product: 'demo', capture: undefined },
  })
  const held = lab.hold((key) => key.includes(':cancel:'))
  const id = begin(missions)
  await held.reached
  missions.drop(id)
  held.release()
  await missions.idle()
  const digests = view(missions, id).cases.flatMap((item) => item.results.map((one) => one.digest))
  const proofs = missions.proofs?.of(id) ?? []
  const complete = proofs.filter((proof) => proof.state === 'complete')
  assert.deepEqual(complete.map((proof) => proof.evidenceDigest).sort(), digests.sort())
  assert.equal(proofs.filter((proof) => proof.state === 'interrupted').length, 1)
})
