import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'

import { chromium } from 'playwright'

import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import { exportDelivery, saveDelivery } from '../../src/modules/axiom/proofs/delivery.js'
import type { ReportDocument } from '../../src/modules/axiom/proofs/delivery/document.js'
import { pdfOf, reportHtml } from '../../src/modules/axiom/proofs/delivery/pdf.js'
import { double, single } from '../support/agents.js'
import { delivered, delivery, planted } from '../support/axiom-deliveries.js'

/** Read every file by the central directory, without the code that wrote the archive. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'))
  let at = zip.readUInt32LE(end + 16)
  for (let index = 0; index < zip.readUInt16LE(end + 10); index++) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50)
    const nameSize = zip.readUInt16LE(at + 28)
    const local = zip.readUInt32LE(at + 42)
    assert.equal(zip.readUInt32LE(local), 0x04034b50)
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const packed = zip.subarray(from, from + zip.readUInt32LE(at + 20))
    const body = zip.readUInt16LE(at + 10) === 0 ? packed : inflateRawSync(packed)
    assert.equal(body.length, zip.readUInt32LE(at + 24))
    files.set(zip.toString('utf8', at + 46, at + 46 + nameSize), body)
    at += 46 + nameSize + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}

const pagesOf = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0
const picturesOf = (pdf: Buffer) =>
  pdf.toString('latin1').match(/\/Subtype\s*\/Image\b/g)?.length ?? 0

test('the package has only the selected files, each one with its SHA-256', async (t) => {
  const { missions, id } = await delivered(t)
  const first = delivery(missions, id)
  const own = first.attachments.filter((item) => item.caseId === 'CT-02')
  const kept = ['image', 'video', 'trace', 'steps'].flatMap(
    (kind) => own.find((item) => item.kind === kind) ?? [],
  )
  assert.equal(kept.length, 4)
  const { digest } = saveDelivery(missions, id, {
    text: 'Texto conferido por uma pessoa.',
    attachments: kept.map((item) => item.id),
    digest: first.digest,
  })
  const file = await exportDelivery(missions, id, 'zip', digest)
  const files = unzip(file.body)
  assert.equal([...files.keys()].filter((name) => name.startsWith('casos/')).length, 4)
  assert.equal(files.get('relatorio.pdf')?.toString('latin1', 0, 5), '%PDF-')
  assert.match(files.get('resumo.txt')?.toString() ?? '', /^Texto conferido/)

  const sums = files.get('SHA256SUMS.txt')?.toString().trim().split('\n') ?? []
  assert.equal(sums.length, files.size - 1)
  for (const line of sums) {
    const [digestOfFile, name = ''] = line.split('  ')
    const body = files.get(name)
    assert.ok(body, name)
    assert.equal(createHash('sha256').update(body).digest('hex'), digestOfFile)
  }
  const metadata = files.get('metadados.json')?.toString() ?? ''
  const listed = [...metadata.matchAll(/"arquivo": "([^"]+)"/g)].map((match) => match[1] ?? '')
  assert.equal(listed.length, 4)
  assert.ok(listed.every((name) => files.has(name)))
  assert.match(metadata, /"anexosNaoIncluidos": [1-9]/)
  // The capture tried to keep a credential, which reaches neither the trace nor the metadata.
  const texts = [...files].filter(([name]) => /\.(?:json|txt)$/.test(name))
  for (const [name, body] of texts) assert.ok(!body.includes(planted.slice(7)), name)
  const trace = [...files].find(([name]) => name.includes('captura-'))?.[1].toString() ?? ''
  // Only the known fields of the capture leave, so an unexpected one is dropped, not masked.
  assert.match(trace, /"schema"/)
  assert.doesNotMatch(trace, /authorization|"note"/)
})

test('the printed report loads nothing from outside and keeps every page', async () => {
  const report: ReportDocument = {
    title: 'Relatório <script>',
    subtitle: 'Teste',
    created: '2026-12-26T10:00:00.000Z',
    blocks: [
      { kind: 'notice', tone: 'fail', text: '<img src="https://exemplo.com.br/x.png">' },
      { kind: 'page' },
      { kind: 'list', items: ['Um', 'Dois'], numbered: true },
    ],
  }
  const html = reportHtml(report)
  assert.doesNotMatch(html, /<script|<img src="http/)
  assert.match(html, /default-src 'none'/)
  const pdf = await pdfOf(report)
  assert.equal(pagesOf(pdf), 2)
  assert.equal(picturesOf(pdf), 0)
})

test('every part of the Word file is valid XML and every link of it has a target', async (t) => {
  const { missions, id } = await delivered(t)
  const file = await exportDelivery(missions, id, 'word', delivery(missions, id).digest)
  const files = unzip(file.body)
  const parts = [...files].filter(([name]) => /\.(?:xml|rels)$/.test(name))
  assert.equal(parts.length, 7)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = await page.evaluate(
    (texts) =>
      texts.filter((text) =>
        new DOMParser().parseFromString(text, 'application/xml').querySelector('parsererror'),
      ).length,
    parts.map(([, body]) => body.toString()),
  )
  assert.equal(errors, 0)
  const body = files.get('word/document.xml')?.toString() ?? ''
  const links = files.get('word/_rels/document.xml.rels')?.toString() ?? ''
  const targets = new Map(
    [...links.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map(([, name, to]) => [name, to]),
  )
  const used = [...body.matchAll(/r:embed="([^"]+)"/g)].map(([, name]) => name)
  assert.ok(used.length > 0)
  for (const name of used) assert.ok(files.has(`word/${targets.get(name)}`), name)
})

test('the PDF of a real recording has the pictures that a person selected', async (t) => {
  // One case and short pauses: the recording is real, and only the time to read it is shorter.
  const { missions, id } = await delivered(
    t,
    {
      plan: () => ({ summary: 'Um caminho.', cases: [double] }),
      challenge: () => ({ summary: 'Nada a acrescentar.', cases: [single] }),
    },
    (options) => beginCapture({ ...options, pace: 0.05 }),
  )
  const first = delivery(missions, id)
  const images = first.attachments.filter((item) => item.kind === 'image' && item.available)
  const video = first.attachments.find((item) => item.kind === 'video' && item.available)
  assert.ok(images.length >= 2)
  // The execution that the report describes is suggested step by step, and no other one.
  const suggested = (part: string) =>
    images.filter((item) => item.selected && item.label.includes(part)).length
  assert.ok(suggested('Executor 1, execução 1,') >= 2)
  assert.equal(suggested('Executor 1, execução 1,'), suggested('CT-01'))
  assert.ok(video && video.bytes > 1000)
  const chosen = [...images.slice(0, 2), video].map((item) => item.id)
  const { digest } = saveDelivery(missions, id, {
    text: first.text,
    attachments: chosen,
    digest: first.digest,
  })
  const pdf = await exportDelivery(missions, id, 'pdf', digest)
  assert.equal(picturesOf(pdf.body), 2)
  const files = unzip((await exportDelivery(missions, id, 'zip', digest)).body)
  const webm = [...files].find(([name]) => name.endsWith('.webm'))?.[1]
  assert.equal(webm?.length, video.bytes)
  assert.equal(webm.toString('hex', 0, 4), '1a45dfa3')
})
