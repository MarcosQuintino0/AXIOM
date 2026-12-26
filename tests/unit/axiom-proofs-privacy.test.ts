import assert from 'node:assert/strict'
import { test } from 'node:test'

import { saveDelivery } from '../../src/modules/axiom/proofs/delivery.js'
import { ContentReader } from '../../src/modules/axiom/proofs/delivery/content.js'
import { draftOf } from '../../src/modules/axiom/proofs/delivery/draft.js'
import { needMaterial, vaultOf } from '../../src/modules/axiom/proofs/delivery/material.js'
import { packageOf } from '../../src/modules/axiom/proofs/delivery/package.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'

test('a trace cannot export unselected steps, API calls or notes written in a different tab', async (t) => {
  const { missions, id } = await delivered(t)
  const view = delivery(missions, id)
  const trace = view.attachments.find((item) => item.kind === 'trace')
  const first = missions.proofs?.of(id)[0]
  assert.ok(first && trace && missions.proofs)
  saveDelivery(missions, id, {
    text: 'Texto revisado',
    attachments: [trace.id],
    digest: view.digest,
  })
  missions.proofs.annotate(id, first.id, 'Anotação da outra aba')
  const draft = draftOf(missions, needMaterial(missions, id))
  assert.deepEqual(
    draft.selected.map((item) => item.id),
    [trace.id],
  )
  const archive = packageOf(draft, new ContentReader(vaultOf(missions), draft.selected), {
    pdf: Buffer.from('%PDF-'),
    created: '2026-12-26T10:00:00.000Z',
  })
  const [manifest] = readZipped(archive, 'metadados.json')
  const [record] = readZipped(archive, 'captura-01.json')
  assert.ok(manifest && record)
  assert.doesNotMatch(manifest, /Anotação da outra aba|anotacoes/)
  assert.match(record, /"schema"/)
  assert.doesNotMatch(record, /steps|exchanges|api-sentinel|step-sentinel|unselected.png/)
})
