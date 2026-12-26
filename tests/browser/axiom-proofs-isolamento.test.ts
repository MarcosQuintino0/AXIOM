import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chromium } from 'playwright'

import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import { hiddenText, outsideGap } from '../../src/modules/axiom/proofs/capture/records.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { assertOnly, isolationRecord, plantOthers, salesOf } from '../support/axiom-isolation.js'
import { completeOf, investigate, investigateAgain, openProofs } from '../support/axiom-proofs.js'
import { until } from '../support/missions.js'

/**
 * The real page, which also keeps what it could show: each document that it received and each
 * value of a field while it is typed. Screenshots and video have nothing besides them and captions.
 */
function watchedPage() {
  const pages: string[] = []
  const typed: string[] = []
  const openBrowser = async () => {
    const browser = await chromium.launch()
    browser.on('context', (context) => {
      context.on('console', (message) => {
        const line = message.text()
        if (line.startsWith('page:')) pages.push(line)
        else typed.push(line)
      })
      void context.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          console.log('page:' + document.documentElement.outerHTML)
        })
        document.addEventListener('input', ({ target }) => {
          if (target instanceof HTMLInputElement) console.log(target.value)
        })
      })
    })
    return browser
  }
  const begin: BeginCapture = (options) => beginCapture({ ...options, pace: 0.05, openBrowser })
  /** Everything since the last call. */
  const take = () => ({ pages: pages.splice(0), typed: typed.splice(0) })
  return { begin, take }
}

type Desk = ReturnType<typeof openProofs>['desk']

/** Proofs of an attempt with the text of every trace, as the vault gives them to a person. */
function keptOf(desk: Desk, id: string): string {
  const proofs = desk.proofs?.of(id) ?? []
  const traces: string[] = []
  const records = proofs.map((proof) => {
    const sizes = new Map<string, number>()
    const files: string[] = []
    for (const media of proof.media) {
      const opened = desk.proofs?.open(id, media.id)
      assert.ok(opened?.state === 'available')
      sizes.set(media.sha256, opened.body.byteLength)
      if (media.kind === 'trace') files.push(opened.body.toString('utf8'))
    }
    for (const file of files) {
      const trace: unknown = JSON.parse(file)
      assert.equal(JSON.stringify(trace, null, 2), file, 'all fields of the trace were read')
      traces.push(isolationRecord(trace, sizes))
    }
    return isolationRecord(proof, sizes)
  })
  assert.ok(traces.length > 0)
  return JSON.stringify([records, traces])
}

test('the pages of two investigations of one base show only their own sales', async (t) => {
  const page = watchedPage()
  const { desk, lab, sent } = openProofs(t, page.begin)
  await plantOthers(lab)
  for (const open of [investigate, investigateAgain]) {
    const id = open(desk, '4527')
    await desk.idle()
    assert.equal(desk.attempt(id)?.outcome, 'failed')
    const owned = salesOf(lab, sent, desk, id)
    const { pages, typed } = page.take()
    assert.ok(pages.some((body) => body.includes('Vendas de fora deste teste')))
    assert.ok(typed.includes('loja sul'))
    for (const body of pages) assertOnly(owned, body, 'page')
    assertOnly(owned, keptOf(desk, id), 'proofs')
    const [first, again] = completeOf(desk, id, 'CT-02')
    assert.equal(again?.reproduces, first?.id)
    assert.deepEqual(first?.gaps, [outsideGap])
    assert.ok(first.steps.every((step) => step.shown))
  }
})

test('a restarted execution with several sales shows only them', async (t) => {
  const page = watchedPage()
  const { desk, lab, sent, start } = openProofs(t, page.begin)
  await plantOthers(lab)
  sent.length = 0
  const id = investigate(desk, '4522')
  await until(() => sent.length >= 2)
  // The session is lost in the middle of the case, and then the panel closes.
  desk.drop(id)
  await desk.close()
  const again = start()
  await again.desk.idle()
  const all = [...sent, ...again.sent]
  assert.equal(new Set(all.map((operation) => operation.key)).size, all.length)
  const owned = salesOf(again.lab, all, again.desk, id)
  assert.equal(owned.size, 4)
  const { pages } = page.take()
  assert.ok(pages.some((body) => body.includes('4 vendas encontradas')))
  for (const body of pages) assertOnly(owned, body, 'page')
  assertOnly(owned, keptOf(again.desk, id), 'proofs')
  const [complete] = completeOf(again.desk, id, 'CT-01')
  assert.ok(complete?.steps.some((step) => step.origin === 'recovered' && step.shown))
})

test('private text never reaches a field, a page or a file', async (t) => {
  const page = watchedPage()
  const { lab, folder } = openProofs(t)
  const reader = lab.reader('A')
  const capture = await page.begin({
    ...{ folder: `${folder}/media`, reader, version: '4.18.2', base: 'A', caseId: 'CT-01' },
    ...{ role: 'executor', round: 1, purpose: 'check', signal: new AbortController().signal },
  })
  const date = '2026-12-20'
  const sold = { kind: 'create-sale', key: 'k', cents: 100, installments: 1, date } as const
  const [receipt] = await capture.perform([sold], async () => [await lab.execute('A', sold)])
  const sale = receipt?.sale ?? ''
  const secrets = ['Cliente 12345678909', 'Anexo C:\\Users\\maria\\nota.txt']
  for (const [index, note] of secrets.entries()) {
    const edit = { kind: 'edit-note', key: `n${index}`, sale, note } as const
    await capture.perform([edit], async () => [await lab.execute('A', edit)])
    assert.equal(reader.sale(sale)?.note, note)
    assert.equal(capture.reader.search(note).length, 1)
  }
  const report = await capture.finish({
    ...{ expected: secrets[0] ?? '', observed: secrets[1] ?? '', status: 'passed' },
  })
  const { pages, typed } = page.take()
  assert.ok(typed.includes(hiddenText))
  assert.ok(pages.some((body) => body.includes(hiddenText)))
  assert.doesNotMatch(JSON.stringify([report, pages, typed]), /12345678909|Cliente|maria|Users/)
  assert.deepEqual(
    report.steps.map((step) => step.shown),
    [true, true, true, false, false],
    report.gaps.join(),
  )
  assert.match(report.gaps.join(' '), /busca do teste foi ocultada/)
})
