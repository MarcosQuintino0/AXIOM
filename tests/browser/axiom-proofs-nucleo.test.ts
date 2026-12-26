import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import { defaultSettings, type Proof } from '../../src/modules/axiom/proofs/model.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { completeOf, investigate, openProofs } from '../support/axiom-proofs.js'

/** The real page, with shorter reading pauses. */
const quick: BeginCapture = (options) => beginCapture({ ...options, pace: 0.05 })

const files = (proof: Proof | undefined, kind: string) =>
  proof?.media.filter((media) => media.kind === kind) ?? []

test('the engine keeps the video and screens of a failure and of its repetition', async (t) => {
  const { desk, sent, folder } = openProofs(t, quick)
  const id = investigate(desk, '4527')
  await desk.idle()

  assert.equal(desk.attempt(id)?.outcome, 'failed')
  const proofs = completeOf(desk, id, 'CT-02')
  assert.equal(proofs.length, 2)
  for (const proof of proofs) {
    assert.deepEqual(proof.gaps, [])
    assert.ok(proof.steps.every((step) => step.shown))
    assert.equal(files(proof, 'video').length, 1)
    assert.ok(files(proof, 'screenshot').length > 1)
    const write = proof.steps.find((step) => step.kind === 'edit-note')
    assert.equal(write?.exchanges.filter((entry) => entry.method === 'POST').length, 1)
    for (const media of proof.media)
      assert.equal(desk.proofs?.open(id, media.id).state, 'available', media.label)
  }
  assert.equal(proofs[1]?.reproduces, proofs[0]?.id)
  // Three executions of two actions each: the page never sends anything twice.
  assert.equal(sent.length, 6)
  assert.equal(new Set(sent.map((operation) => operation.key)).size, 6)
  assert.deepEqual(readdirSync(join(folder, 'proofs', 'staging')), [])
})

test(
  'closing the panel stops the filming, and a restart sends nothing twice',
  { timeout: 60_000 },
  async (t) => {
    // With the normal pauses the recording would take much longer than the limit below.
    const { desk, sent, start, folder, started } = openProofs(t, beginCapture)
    const id = investigate(desk, '4527')
    await started
    assert.equal(sent.length, 1)
    const asked = Date.now()
    await desk.close()
    assert.ok(Date.now() - asked < 10_000)

    const again = start()
    again.desk.proofs?.configure({ ...defaultSettings, images: false, video: false, apiLog: false })
    await again.desk.idle()
    assert.equal(again.desk.attempt(id)?.outcome, 'failed')
    const keys = [...sent, ...again.sent].map((operation) => operation.key)
    assert.equal(new Set(keys).size, keys.length)
    assert.equal(keys.length, 6)
    assert.deepEqual(readdirSync(join(folder, 'proofs', 'staging')), [])
  },
)

test('a recovered action is shown by the page and not sent again', async (t) => {
  const { desk, sent } = openProofs(t, quick)
  const id = investigate(desk, '4523')
  await desk.idle()

  const [lost, complete] = desk.proofs?.of(id) ?? []
  assert.equal(lost?.state, 'interrupted')
  assert.equal(files(lost, 'video').length, 1)
  assert.equal(complete?.state, 'complete')
  assert.ok(complete.steps.every((step) => step.origin !== 'performed'))
  assert.ok(files(complete, 'screenshot').length > 0)
  assert.equal(sent.length, 2)
})
