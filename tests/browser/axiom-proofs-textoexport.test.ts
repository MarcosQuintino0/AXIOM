/* After a person edits the text, no exported file brings back what the agents thought. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'

import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import {
  exportDelivery,
  resetDelivery,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { double, observed, single } from '../support/agents.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'

/** Words that only the agents wrote: two conclusions and two objections. */
const opinions = ['Conclusaoexecutor', 'Parecerrevisor', 'Motivoexecutor', 'Motivorevisor']
const [conclusion, verdict, doubt, objection] = opinions

const letters = (text: string) => text.replace(/\s+/g, '')
const decoded = (hex: string) => Buffer.from(hex, 'hex').swap16().toString('utf16le')

/** Glyph to text of one font, from the table that lets a reader copy the text of the PDF. */
function glyphsOf(table: string): Map<number, string> {
  const glyphs = new Map<number, string>()
  for (const [, block = ''] of table.matchAll(/beginbfchar([^]*?)endbfchar/g))
    for (const [, from = '', to = ''] of block.matchAll(/<(\w+)>\s*<(\w+)>/g))
      glyphs.set(parseInt(from, 16), decoded(to))
  for (const [, block = ''] of table.matchAll(/beginbfrange([^]*?)endbfrange/g))
    for (const [, from = '', to = '', first = ''] of block.matchAll(/<(\w+)>\s*<(\w+)>\s*<(\w+)>/g))
      for (let glyph = parseInt(from, 16); glyph <= parseInt(to, 16); glyph++)
        glyphs.set(
          glyph,
          String.fromCharCode(decoded(first).charCodeAt(0) + glyph - parseInt(from, 16)),
        )
  return glyphs
}

/** Text of a PDF printed by Chromium, without spaces. */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1')
  const objects = new Map(
    [...raw.matchAll(/(?:^|\n)(\d+) 0 obj\s([^]*?)\nendobj/g)].map(([, id, body]) => [id, body]),
  )
  const streamOf = (body = '') => {
    const at = body.indexOf('stream\n')
    if (at < 0 || !body.slice(0, at).includes('/FlateDecode')) return ''
    return inflateSync(Buffer.from(body.slice(at + 7), 'latin1')).toString('latin1')
  }
  const fonts = new Map(
    [...raw.matchAll(/\/(F\d+) (\d+) 0 R/g)].map(([, name, id = '']) => {
      const table = /\/ToUnicode (\d+) 0 R/.exec(objects.get(id) ?? '')?.[1] ?? ''
      return [name, glyphsOf(streamOf(objects.get(table)))]
    }),
  )
  let text = ''
  for (const [, id = ''] of raw.matchAll(/\/Contents (\d+) 0 R/g)) {
    let glyphs = new Map<number, string>()
    for (const [, font, hex = ''] of streamOf(objects.get(id)).matchAll(
      /\/(F\d+) [\d.]+ Tf|<([\dA-Fa-f]+)>/g,
    )) {
      if (font) glyphs = fonts.get(font) ?? glyphs
      for (const code of hex.match(/.{4}/g) ?? []) text += glyphs.get(parseInt(code, 16)) ?? ''
    }
  }
  return letters(text)
}

/** Every exported file as text, without spaces. */
async function filesOf(desk: Missions, id: string) {
  const { digest } = delivery(desk, id)
  const body = async (format: 'summary' | 'pdf' | 'word' | 'zip') =>
    (await exportDelivery(desk, id, format, digest)).body
  const zip = await body('zip')
  return {
    summary: letters((await body('summary')).toString()),
    word: letters(
      readZipped(await body('word'), 'word/document.xml')
        .join()
        .replace(/<[^>]+>/g, ''),
    ),
    pdf: pdfText(await body('pdf')),
    metadata: letters(readZipped(zip, 'metadados.json').join()),
    package: letters(readZipped(zip, '').join()),
  }
}

test('an opinion that a person removed is in no exported file', async (t) => {
  const { missions, id } = await delivered(t, {
    plan: () => ({ summary: 'Plano.', cases: [single, double] }),
    assess: (asked) => ({
      summary: `${conclusion}.`,
      readings: observed(asked).map(({ caseId, resultadoDoMotor }) => ({
        caseId,
        verdict: caseId === 'CT-01' ? 'unknown' : resultadoDoMotor,
        explanation: `${doubt} sem ponto`,
      })),
    }),
    challenge: () => ({ summary: 'Desafio.', cases: [single] }),
    judge: (asked) => ({
      opinion: `${verdict}.`,
      decisions: observed(asked).map(({ caseId }) => ({
        caseId,
        agrees: caseId !== 'RV-01',
        reason: `${objection}.`,
      })),
    }),
  })
  const first = delivery(missions, id)
  const prepared = await filesOf(missions, id)
  for (const [name, content] of Object.entries(prepared))
    for (const word of opinions) assert.ok(content.includes(word), `${name}: ${word}`)

  const attachments = first.attachments.filter((item) => item.selected).map((item) => item.id)
  const { digest } = saveDelivery(missions, id, {
    text: 'Texto da pessoa.',
    attachments,
    digest: first.digest,
  })
  const edited = await filesOf(missions, id)
  assert.equal(edited.summary, 'Textodapessoa.')
  for (const [name, content] of Object.entries(edited))
    for (const word of [...opinions, 'opiniaoDosAgentes', 'Conclusãodosagentes'])
      assert.ok(!content.includes(word), `${name}: ${word}`)

  // The facts, the limits and the evidence stay.
  for (const name of ['word', 'pdf', 'metadata'] as const)
    for (const kept of [
      'Orevisornãoconcordou.',
      'nãosustentouoresultadodolaboratório.',
      'Nãoconfirmaocomportamentoemprodução.',
      'CT-02',
    ])
      assert.ok(edited[name].includes(kept), `${name}: ${kept}`)
  const digests = (text: string) => text.match(/"sha256DaEvidencia":"\w{64}"/g) ?? []
  assert.ok(digests(edited.metadata).length > 0)
  assert.deepEqual(digests(edited.metadata), digests(prepared.metadata))

  // The investigation keeps the original answers, and the prepared text can come back.
  const answers = JSON.stringify(missions.attempt(id)?.turns)
  for (const word of opinions) assert.ok(answers.includes(word), word)
  assert.equal(resetDelivery(missions, id, digest).text, first.text)
})

test('an opinion that the person kept stays only in the text of the person', async (t) => {
  const { missions, id } = await delivered(t, {
    judge: (asked) => ({
      opinion: `${verdict}.`,
      decisions: observed(asked).map(({ caseId }) => ({
        caseId,
        agrees: caseId !== 'RV-01',
        reason: `${objection}.`,
      })),
    }),
  })
  const { text, digest } = delivery(missions, id)
  saveDelivery(missions, id, { text: `${text}\nFim.`, attachments: [], digest })
  const { word, metadata } = await filesOf(missions, id)
  assert.equal(word.split(String(verdict)).length, 2)
  // The untouched section of limits is not written again without the words of the agent.
  assert.equal(word.split('Oquenãofoiprovado').length, 2)
  assert.ok(!metadata.includes(String(verdict)) && !metadata.includes(String(objection)))
})
