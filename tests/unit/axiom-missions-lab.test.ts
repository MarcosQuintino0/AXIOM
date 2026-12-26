import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { openDestination } from '../../src/modules/axiom/missions/destination.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { BaseName, Laboratory, Publication } from '../../src/modules/axiom/missions/model.js'

function folderFor(context: TestContext, close: () => void) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-market-'))
  context.after(() => {
    close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  return folder
}

function fresh(context: TestContext) {
  const open: Laboratory[] = []
  const folder = folderFor(context, () => open.at(-1)?.close())
  const start = () => {
    const lab = openLaboratory(folder, { latency: 1 })
    open.push(lab)
    return lab
  }
  return { lab: start(), start }
}

async function sell(lab: Laboratory, base: BaseName, key: string) {
  const receipt = await lab.execute(base, {
    kind: 'create-sale',
    key,
    cents: 15_000,
    installments: 1,
    date: '2026-12-20',
  })
  return lab.reader(base).sale(receipt.sale) ?? assert.fail()
}

const cancel = (sale: string, key: string) => ({ kind: 'cancel-sale', key, sale }) as const

for (const [version, requests] of [
  ['4.18.2', 2],
  ['4.18.3', 1],
] as const) {
  test(`simultaneous cancellations in ${version} record ${requests} requests`, async (context) => {
    const { lab } = fresh(context)
    lab.install('A', version)
    const sale = await sell(lab, 'A', 'sale')

    await Promise.all([
      lab.execute('A', cancel(sale.id, 'one')),
      lab.execute('A', cancel(sale.id, 'two')),
    ])

    assert.equal(lab.reader('A').refunds(sale.payment).length, requests)
    const credits = lab
      .reader('A')
      .movements(sale.id)
      .filter((item) => item.cents < 0)
    assert.deepEqual(
      credits.map((item) => item.cents),
      [-15_000],
    )
  })
}

test('a later cancellation and a repeated key add no effect', async (context) => {
  const { lab } = fresh(context)
  const sale = await sell(lab, 'A', 'sale')
  assert.equal(sale.id, 'V-104')
  assert.equal(sale.payment, 'P-77')

  const first = await lab.execute('A', cancel(sale.id, 'one'))
  const again = await lab.execute('A', cancel(sale.id, 'one'))
  await lab.execute('A', cancel(sale.id, 'two'))

  assert.deepEqual(again, first)
  assert.deepEqual(
    lab
      .reader('A')
      .refunds(sale.payment)
      .map((item) => item.id),
    ['E-41'],
  )
  assert.equal(lab.find('A', 'unknown'), undefined)
  await assert.rejects(lab.execute('A', cancel('V-999', 'three')), /Unknown sale/)
})

test('effects survive reopening the laboratory', async (context) => {
  const { lab, start } = fresh(context)
  const sale = await sell(lab, 'A', 'sale')
  lab.close()

  const reopened = start()

  assert.equal(reopened.find('A', 'sale')?.sale, sale.id)
  assert.equal(reopened.reader('A').sale(sale.id)?.cents, 15_000)
})

test('installing restores one base and never reuses identifiers', async (context) => {
  const { lab } = fresh(context)
  const first = await sell(lab, 'A', 'sale')
  const other = await sell(lab, 'B', 'sale')

  const installed = lab.install('A', '4.18.3')

  assert.deepEqual(installed, { base: 'A', version: '4.18.3', generation: 2 })
  assert.equal(lab.reader('A').sale(first.id), undefined)
  assert.equal(lab.reader('A').sale(other.id), undefined)
  assert.equal(lab.reader('B').sale(other.id)?.id, other.id)
  assert.notEqual((await sell(lab, 'A', 'sale')).id, first.id)
  assert.throws(() => lab.install('A', '9.9.9'), /Unknown version/)
})

test('a cancellation that crosses an installation writes nothing', async (context) => {
  const { lab } = fresh(context)
  const sale = await sell(lab, 'A', 'sale')

  const waiting = lab.execute('A', cancel(sale.id, 'one'))
  lab.install('A', '4.18.2')

  await assert.rejects(waiting, /installed again/)
  assert.equal(lab.find('A', 'one'), undefined)
  assert.deepEqual(lab.reader('A').refunds(sale.payment), [])
})

test('the destination keeps one post per operation', (context) => {
  let destination: ReturnType<typeof openDestination> | undefined
  const folder = folderFor(context, () => destination?.close())
  destination = openDestination(folder)
  const publication: Publication = {
    id: 'p',
    kind: 'report',
    attempt: 'a',
    ticketNumber: '4521',
    version: '4.18.2',
    target: 'Zoho simulado',
    text: 'Parecer',
    attachments: [],
    digest: 'abc',
    state: 'sending',
    approved: '',
    receipt: '',
  }

  const first = destination.deliver('op', publication)
  const second = destination.deliver('op', publication)
  const note = destination.deliver('note', { ...publication, kind: 'note' })
  destination.close()
  destination = openDestination(folder)

  assert.deepEqual(first, { receipt: 'Z-0038', digest: 'abc' })
  assert.deepEqual(second, first)
  assert.equal(note.receipt, 'RN-0007')
  assert.deepEqual(destination.find('op'), first)
  assert.equal(destination.find('other'), undefined)
})
