import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { crc32 } from 'node:zlib'

import { Refusal } from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'
import {
  exportDelivery,
  readFormat,
  resetDelivery,
  retestComparison,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import { zipOf } from '../../src/modules/axiom/proofs/delivery/archive.js'
import type { DeliveryDesk } from '../../src/modules/axiom/proofs/delivery/model.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { double, single } from '../support/agents.js'
import { delivered, delivery, planted, retested } from '../support/axiom-deliveries.js'

test('an archive keeps names, bytes and checksums, and refuses a name that leaves it', () => {
  const body = Buffer.from('ação e código '.repeat(50))
  const zip = zipOf([{ name: 'casos/ação.txt', body }], new Date('2026-12-26T10:20:30Z'))
  assert.deepEqual(readZipped(zip, 'ação.txt'), [body.toString()])
  const central = zip.readUInt32LE(zip.length - 6)
  assert.equal(zip.readUInt32LE(central + 16), crc32(body))
  for (const name of ['../fora.txt', '/raiz.txt', 'a\\b.txt', 'c:/x.txt', 'a//b.txt'])
    assert.throws(() => zipOf([{ name, body }], new Date()), /Unsafe archive name/)
  assert.throws(
    () =>
      zipOf(
        [...'aA'].map((name) => ({ name, body })),
        new Date(),
      ),
    /Repeated/,
  )
})

test('the draft tells the failure, the coverage and what was not proved', async (t) => {
  const { missions, id } = await delivered(t)
  const view = delivery(missions, id)
  assert.equal(view.ready, true)
  assert.deepEqual(view.blockers, [])
  assert.equal(view.verdict, 'failed')
  assert.match(view.headline, /Falha confirmada em CT-02/)
  assert.match(view.text, /Observado: .*solicitações de estorno: 2/)
  assert.match(view.text, /O que não foi provado:/)
  assert.match(view.limits.at(-1) ?? '', /Não confirma o comportamento em produção/)
  const failed = view.cases.find((item) => item.id === 'CT-02')
  assert.match(failed?.result ?? '', /Falhou em \d de \d execuções/)
  assert.ok((failed?.steps.length ?? 0) >= 2)
  // Every execution that failed is suggested, with video and records. Only the one that the
  // report describes has pictures, so that they never show the sale of another execution.
  const own = view.attachments.filter((item) => item.caseId === 'CT-02')
  assert.ok(own.every((item) => item.available))
  for (const item of own)
    assert.equal(
      item.selected,
      item.kind !== 'image' || item.label.includes('Executor 1, execução 1'),
    )
  assert.deepEqual([...new Set(own.map((item) => item.kind))].sort(), [
    'image',
    'steps',
    'trace',
    'video',
  ])
})

test('downloading the automatic draft never freezes it as an edit', async (t) => {
  const { missions, id } = await delivered(t)
  const first = delivery(missions, id)
  const selected = first.attachments.filter((item) => item.selected).map((item) => item.id)
  assert.ok(selected.length > 0)
  const input = { text: first.text.replaceAll('\n', '\r\n'), digest: first.digest }
  const same = saveDelivery(missions, id, { ...input, attachments: selected.reverse() })
  assert.equal(same.edited, false)
  assert.equal(same.digest, first.digest)
  const fewer = saveDelivery(missions, id, { ...input, attachments: selected.slice(1) })
  assert.equal(fewer.edited, true)
  assert.notEqual(fewer.digest, first.digest)
})

test('an edited text and its files survive a restart and can be undone', async (t) => {
  const { missions, id, open } = await delivered(t)
  const first = delivery(missions, id)
  const chosen = first.attachments.filter((item) => item.kind === 'image').slice(0, 1)
  const attachments = chosen.map((item) => item.id)
  const input = { text: ' Texto revisado.\r\nSegunda linha. ', attachments, digest: first.digest }
  const saved = saveDelivery(missions, id, input)
  assert.equal(saved.text, 'Texto revisado.\nSegunda linha.')
  assert.equal(saved.edited, true)
  assert.throws(() => saveDelivery(missions, id, input), /mudou desde a sua leitura/)
  await missions.close()

  const again = open()
  const kept = delivery(again, id)
  assert.equal(kept.digest, saved.digest)
  assert.deepEqual(
    kept.attachments.filter((item) => item.selected).map((item) => item.id),
    attachments,
  )
  const file = await exportDelivery(again, id, 'summary', kept.digest)
  assert.equal(file.body.toString(), 'Texto revisado.\nSegunda linha.\n')
  const reset = resetDelivery(again, id, kept.digest)
  assert.equal(reset.edited, false)
  assert.equal(reset.digest, first.digest)
})

test('a private value never leaves in the text, and a link that exposes something is refused', async (t) => {
  const { missions, id } = await delivered(t)
  const save = (text: string) =>
    saveDelivery(missions, id, { text, attachments: [], digest: delivery(missions, id).digest })
  const saved = save(`Contato ana@exemplo.com.br, ${planted}, C:\\Users\\ana\\prova.png`)
  assert.doesNotMatch(saved.text, /ana|abcdefghijklmnop/)
  assert.match(save('Veja https://exemplo.com.br/chamado/1').text, /https:\/\/exemplo/)
  for (const link of [
    'http://exemplo.com.br/a',
    'https://localhost:3000/a',
    'https://127.0.0.1/a',
    'https://eu:senha@exemplo.com.br/a',
    'https://exemplo.com.br/a?token=abc',
    'file:///c/prova.png',
  ])
    assert.throws(() => save(`Veja ${link}`), Refusal, link)
  for (const text of ['  ', 'a'.repeat(20_001)]) assert.throws(() => save(text), Refusal)
})

test('files of another attempt can never be selected', async (t) => {
  const { missions, id } = await delivered(t)
  const [arrival] = missions.receive('one')
  assert.ok(arrival)
  const other = missions.start(arrival.id, arrival.attempts.length + 1, teamOf('light'))
  await missions.idle()
  assert.notEqual(other, id)
  const foreign = delivery(missions, id).attachments[0]
  const view = delivery(missions, other)
  assert.ok(foreign && !view.attachments.some((item) => item.id === foreign.id))
  const input = { text: 'Texto', attachments: [foreign.id], digest: view.digest }
  assert.throws(() => saveDelivery(missions, other, input), /não está disponível nesta/)
})

test('a file that was deleted is explained and leaves the selection', async (t) => {
  const { missions, id } = await delivered(t)
  const before = delivery(missions, id)
  missions.proofs?.discard(id)
  const after = delivery(missions, id)
  const pictures = after.attachments.filter((item) => item.kind === 'image')
  assert.ok(pictures.length > 0)
  assert.ok(pictures.every((item) => !item.selected && item.note === 'O arquivo foi apagado.'))
  await assert.rejects(exportDelivery(missions, id, 'word', before.digest), /mudou desde/)
  // Steps and records stay, because they are part of the metadata.
  assert.ok(after.attachments.some((item) => item.kind === 'steps' && item.selected))
})

test('evidence changed after the record blocks every export', async (t) => {
  const { missions, id, folder } = await delivered(t)
  const db = new DatabaseSync(join(folder, 'missions.db'))
  db.exec("UPDATE results SET evidence=replace(evidence,'estorno: 2','estorno: 1')")
  db.close()
  const view = delivery(missions, id)
  assert.match(view.blockers.join(), /foi alterada depois do registro/)
  assert.equal(view.verdict, 'unknown')
  assert.ok(!view.attachments.some((item) => item.caseId === 'CT-02'))
  await assert.rejects(exportDelivery(missions, id, 'summary', view.digest), Refusal)
})

test('the Word file is a real document with the text and the selected pictures', async (t) => {
  const { missions, id } = await delivered(t)
  const first = delivery(missions, id)
  const image = first.attachments.find((item) => item.kind === 'image')
  assert.ok(image)
  const text = 'Resumo <revisado> & aprovado'
  const { digest } = saveDelivery(missions, id, {
    text,
    attachments: [image.id],
    digest: first.digest,
  })
  const file = await exportDelivery(missions, id, readFormat('word'), digest)
  assert.match(file.name, /\.docx$/)
  const [body = ''] = readZipped(file.body, 'word/document.xml')
  assert.match(body, /Resumo &lt;revisado&gt; &amp; aprovado/)
  // The person removed the limits from the text, and the report still shows them.
  assert.match(body, /O que não foi provado/)
  assert.match(body, /Não confirma o comportamento em produção/)
  assert.equal(body.match(/<w:drawing>/g)?.length, 1)
  assert.equal(readZipped(file.body, '.png').length, 1)
  assert.equal(readZipped(file.body, '[Content_Types].xml').length, 1)
  assert.throws(() => readFormat('html'), Refusal)
})

test('a retest with an open case, or without the same test, does not prove the correction', async (t) => {
  // Not a real defect: this check asks for something that the product does not promise.
  const wrong = { ...single, checks: [{ check: 'receipt-count', sale: 'venda1', expected: 9 }] }
  const found = { ...double, title: 'Outro caminho', basis: 'aceite-1' }
  let reviews = 0
  const { missions, id } = await delivered(t, {
    challenge: () => ({ summary: 'Casos do revisor.', cases: [reviews++ === 0 ? found : wrong] }),
  })
  const retest = await retested(missions, id)
  // The retest repeats the finding of the reviewer. Both are compared, and the open case blocks.
  const complete = retestComparison(missions, retest)
  assert.equal(complete?.cases.find((item) => item.caseId === 'RV-01')?.verdict, 'fixed')
  assert.match(complete.summary, /RV-01, caso do revisor, ficou sem conclusão/)
  assert.equal(missions.publication(retest, 'note'), undefined)
  // The same retest, as one that did not repeat that test.
  const desk: DeliveryDesk = {
    catalog: missions.catalog,
    proofs: missions.proofs,
    attempt: (wanted) => {
      const view = missions.attempt(wanted)
      if (view?.id !== retest) return view
      return { ...view, cases: view.cases.filter((item) => item.spec.title !== found.title) }
    },
  }
  const comparison = retestComparison(desk, retest)
  assert.equal(comparison?.comparable, false)
  assert.deepEqual(
    comparison.cases.map((item) => [item.caseId, item.verdict]),
    [
      ['CT-02', 'fixed'],
      ['RV-01', 'not-comparable'],
      ['CT-01', 'kept'],
    ],
  )
  assert.match(comparison.summary, /não pôde ser comparado: RV-01/)
  // The same ID names another test now, and that one has no base in the rules.
  assert.doesNotMatch(comparison.summary, /Achado adicional/)
  assert.match(comparison.summary, /RV-01, caso do revisor, ficou sem conclusão/)
  assert.notEqual(delivery(missions, retest).verdict, 'passed')
})

test('a retest is compared with the same test, on another version and with new data', async (t) => {
  const { missions, id } = await delivered(t)
  const retest = await retested(missions, id)
  const comparison = retestComparison(missions, retest)
  assert.equal(comparison?.comparable, true)
  assert.equal(comparison.from, '4.18.2')
  assert.equal(comparison.to, '4.18.3')
  assert.equal(comparison.cases.find((item) => item.caseId === 'CT-02')?.verdict, 'fixed')
  const view = delivery(missions, retest)
  assert.equal(view.verdict, 'passed')
  assert.match(view.headline, /agora passou, com o mesmo teste e dados novos: CT-02\.$/)
  assert.equal(retestComparison(missions, id), undefined)
})

test('a failure that only the reviewer found is not an answer to the ticket', async (t) => {
  const { missions, id } = await delivered(t, {
    plan: () => ({ summary: 'Um caminho.', cases: [single] }),
    challenge: () => ({ summary: 'Outro caminho.', cases: [double] }),
  })
  const view = delivery(missions, id)
  const found = view.cases.find((item) => item.id === 'RV-01')
  assert.equal(found?.status, 'failed')
  assert.equal(found.additional, true)
  assert.notEqual(view.verdict, 'passed')
  assert.match(view.headline, /Achado adicional em RV-01/)
  assert.match(view.text, /achado adicional/)
  assert.doesNotMatch(view.headline, /foi corrigido\.$|chamado corrigido/)
})
