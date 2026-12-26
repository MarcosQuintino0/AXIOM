import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import * as pieces from '../../src/modules/axiom/design/proof.js'
import { readRange } from '../../src/modules/axiom/proof-files.js'
import { idIn, marketFolder, openMarket } from '../support/axiom-market.js'

const hostile = '"><img src=x onerror=alert(1)>'

/** One finished investigation of ticket 4521, with records and without a browser. */
async function investigated(context: TestContext, proofs = true) {
  let close = () => Promise.resolve()
  // Hooks run in order, and the databases must close before their folder is removed.
  context.after(() => close())
  const market = await openMarket(
    marketFolder(context),
    proofs ? { proofs: { capture: false } } : {},
  )
  close = market.close
  const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
  const start = { op: 'mission-start', id: ticket, effort: 'light', expected: '1' }
  const id = idIn(await market.go(start))
  await market.desk.idle()
  const failed = market.desk.attempt(id)?.cases.find((item) => item.status === 'failed')
  assert.ok(failed)
  return { market, id, caseId: failed.spec.id }
}
type Market = Awaited<ReturnType<typeof openMarket>>

const hiddenValue = (html: string, name: string) =>
  new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? ''
const checked = (html: string) =>
  [...html.matchAll(/name="attachments" value="([^"]+)" checked/g)].map(([, id = '']) => id)

/** Send the form of the delivery with repeated fields and return the address of the answer. */
async function sendForm(market: Market, fields: [string, string][]) {
  const page = await fetch(market.address)
  const policy = page.headers.get('content-security-policy') ?? ''
  const csrf = /'nonce-([^']+)'/.exec(policy)?.[1] ?? ''
  const answer = await fetch(market.address, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: new URL(market.url).origin },
    body: new URLSearchParams([['csrf', csrf], ...fields]),
  })
  assert.equal(answer.status, 303)
  return answer.headers.get('location') ?? ''
}

test('every evidence piece escapes external text', () => {
  const media = { kind: 'video', src: hostile, label: hostile, width: 1, height: 1 } as const
  const markup = [
    pieces.stage({ media: { ...media, poster: hostile }, download: hostile, next: hostile }),
    pieces.stage({ media: { ...media, kind: 'image' }, download: hostile, previous: hostile }),
    pieces.film([{ href: hostile, label: hostile, image: hostile, current: true }]),
    pieces.gallery([
      { href: hostile, title: hostile, detail: hostile, image: hostile, video: true, markHtml: '' },
    ]),
    pieces.moments([{ label: hostile, notes: [hostile], at: 1000 }]),
    pieces.changes(hostile, [{ name: hostile, before: hostile, after: hostile }], hostile),
    pieces.exchange({
      id: hostile,
      title: hostile,
      detail: hostile,
      request: { [hostile]: hostile },
      response: {},
    }),
    pieces.attachment({
      id: hostile,
      label: hostile,
      detail: hostile,
      selected: true,
      available: true,
      image: hostile,
    }),
    pieces.toggle({ name: hostile, label: hostile, text: hostile, on: true }),
  ]
  for (const html of markup) assert.doesNotMatch(html, /<img src=x/, html)
})

test('an unavailable attachment can never be marked', () => {
  const base = { id: 'a', label: 'Vídeo', detail: 'Expirou', selected: true }
  assert.match(pieces.attachment({ ...base, available: false }), / disabled>/)
  assert.doesNotMatch(pieces.attachment({ ...base, available: false }), / checked/)
  assert.match(pieces.attachment({ ...base, available: true }), / checked>/)
})

test('a player range is answered inside the file and never outside of it', () => {
  const cases: [string | undefined, ReturnType<typeof readRange>][] = [
    [undefined, undefined],
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=90-500', { start: 90, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    ['bytes=-0', null],
    ['bytes=100-', null],
    ['bytes=20-10', undefined],
    ['bytes=-', undefined],
    ['bytes=0-1,5-6', undefined],
    ['items=0-1', undefined],
  ]
  for (const [header, expected] of cases)
    assert.deepEqual(readRange(header, 100), expected, header ?? 'none')
})

test('the result leads to the evidence of the case, with steps, data and what is missing', async (t) => {
  const { market, id, caseId } = await investigated(t)
  const mission = await market.get(`?view=mission&id=${id}`)
  assert.match(mission, /id="proofs"/)
  assert.ok(mission.includes(`view=mission-proof&amp;id=${id}&amp;case=${caseId}`))
  assert.ok(mission.includes(`view=mission-delivery&amp;id=${id}`))
  const page = await market.get(`?view=mission-proof&id=${id}&case=${caseId}`)
  const [proof] = market.desk.proofs?.of(id).filter((item) => item.caseId === caseId) ?? []
  assert.ok(proof)
  for (const text of ['Esperado', 'Obtido', 'Passos', 'Dados antes e depois', 'Estornos'])
    assert.ok(page.includes(text), text)
  assert.match(page, /Situação<\/th><td>Paga<\/td><td><strong>Cancelada</, 'from the created sale')
  assert.match(page, /Sem vídeo ou imagem desta execução/)
  assert.match(page, /Senhas, chaves e cabeçalhos não são gravados/)
  assert.ok(page.includes(`href="?view=mission&amp;id=${id}"`), 'way back to the investigation')
  assert.doesNotMatch(page, /<video/)
})

test('an execution of another case is refused instead of replaced', async (t) => {
  const { market, id, caseId } = await investigated(t)
  const other = market.desk.proofs?.of(id).find((item) => item.caseId !== caseId)
  assert.ok(other)
  for (const query of [
    `case=${caseId}&proof=${other.id}`,
    `case=${caseId}&proof=../../missions.db`,
    'case=CT-999',
  ])
    assert.match(
      await market.get(`?view=mission-proof&id=${id}&${query}`),
      /Evidência indisponível/,
      query,
    )
})

test('without the evidence turned on nothing of it appears or answers', async (t) => {
  const { market, id, caseId } = await investigated(t, false)
  const mission = await market.get(`?view=mission&id=${id}`)
  assert.doesNotMatch(mission, /id="proofs"|mission-delivery/)
  assert.doesNotMatch(await market.get('?view=settings'), /id="provas"/)
  assert.match(
    await market.get(`?view=mission-proof&id=${id}&case=${caseId}`),
    /Evidência indisponível/,
  )
  assert.equal((await market.post({ op: 'proof-settings', id: '' })).status, 409)
  const file = await fetch(`${market.address}?view=delivery-file&id=${id}&format=summary`)
  assert.equal(file.status, 404)
})

test('files are never served by another product, by an unknown ID or by a path', async (t) => {
  const { market, id } = await investigated(t)
  const unknown = 'a'.repeat(32)
  for (const media of [unknown, '../missions.db', '%2e%2e', ''])
    assert.equal(
      (await fetch(`${market.address}?view=proof-media&id=${id}&media=${media}`)).status,
      404,
    )
  const clinic = await fetch(`${market.url}?view=proof-media&id=${id}&media=${unknown}`)
  assert.equal(clinic.status, 404)
  const exported = await fetch(`${market.url}?view=delivery-file&id=${id}&format=summary`)
  assert.equal(exported.status, 404)
  const policy = async (address: string) =>
    (await fetch(address)).headers.get('content-security-policy') ?? ''
  assert.match(await policy(market.address), /default-src 'none'.*; media-src 'self'$/)
  assert.doesNotMatch(await policy(market.url), /media-src/)
})

test('the delivery exports only the text and the files that were saved', async (t) => {
  const { market, id } = await investigated(t)
  const page = await market.get(`?view=mission-delivery&id=${id}`)
  const suggested = checked(page)
  assert.ok(suggested.length > 1)
  const [kept = ''] = suggested
  const target = await sendForm(market, [
    ['op', 'mission-delivery-save'],
    ['id', id],
    ['digest', hiddenValue(page, 'digest')],
    ['text', 'Conferi a falha do cancelamento em dobro.'],
    ['attachments', kept],
    ['format', 'summary'],
  ])
  assert.match(target, /file=summary/)
  const saved = await (await fetch(new URL(target, market.address))).text()
  assert.deepEqual(checked(saved), [kept])
  assert.match(saved, /<meta http-equiv="refresh"/)
  const digest = hiddenValue(saved, 'digest')
  const address = `${market.address}?view=delivery-file&id=${id}&format=summary&digest=`
  const file = await fetch(address + digest)
  assert.equal(file.status, 200)
  assert.match(file.headers.get('content-disposition') ?? '', /^attachment; filename="[\w.-]+"$/)
  assert.match(await file.text(), /Conferi a falha do cancelamento em dobro/)
  const old = await fetch(address + 'forged', { redirect: 'manual' })
  assert.equal(old.status, 303, 'an address without the current digest exports nothing')
  assert.match(old.headers.get('location') ?? '', /notice=/)
})

test('a refused delivery keeps what the person typed and says why', async (t) => {
  const { market, id } = await investigated(t)
  const answer = await market.post(
    {
      op: 'mission-delivery-save',
      id,
      digest: 'old',
      text: `Texto que não pode sumir ${hostile}`,
      format: 'pdf',
    },
    { referer: `${market.address}?view=mission-delivery&id=${id}&file=pdf` },
  )
  const target = answer.headers.get('location') ?? ''
  assert.match(target, /notice=/)
  assert.doesNotMatch(target, /file=/, 'a refused save never starts a download')
  const page = await (await fetch(new URL(target, market.address))).text()
  assert.match(page, /Texto que não pode sumir &quot;&gt;&lt;img/)
  assert.match(page, /O conteúdo mudou desde a sua leitura/)
  assert.doesNotMatch(page, /http-equiv="refresh"/)
})

test('preferences are saved, validated and shown again', async (t) => {
  const { market } = await investigated(t)
  const page = await market.get('?view=settings')
  assert.match(page, /id="provas"/)
  assert.match(page, /A proteção de dados está sempre ligada/)
  const input = { op: 'proof-settings', id: '', images: '1', limitMegabytes: '200' }
  await market.go({ ...input, retentionDays: '7' })
  assert.deepEqual(market.desk.proofs?.settings(), {
    images: true,
    video: false,
    keepPassed: false,
    apiLog: false,
    recordReproduction: false,
    retentionDays: 7,
    limitMegabytes: 200,
  })
  for (const retentionDays of ['', '0', '7.5', '1e9', 'sete']) {
    const answer = await market.post(
      { ...input, retentionDays },
      { referer: market.address + '?view=settings' },
    )
    const address = answer.headers.get('location') ?? ''
    assert.match(address, /notice=/, retentionDays)
    const refused = await market.get(new URL(address, market.address).search)
    assert.match(refused, /aria-describedby="error-retentionDays" autofocus/)
    assert.match(refused, /Informe um número inteiro de 1 a 365/)
  }
  assert.equal(market.desk.proofs?.settings().retentionDays, 7)
})

test('evidence only changes by a form of this page', async (t) => {
  const { market, id, caseId } = await investigated(t)
  const proof = market.desk.proofs?.of(id).find((item) => item.caseId === caseId)?.id ?? ''
  const note = { op: 'proof-annotate', id, proof, text: 'Forjada' }
  const forged = await market.post({ ...note, csrf: 'forged' })
  assert.equal(forged.status, 403)
  const outside = await market.post(note, { origin: 'http://example.test' })
  assert.equal(outside.status, 403)
  await fetch(`${market.address}?${new URLSearchParams(note).toString()}`)
  assert.deepEqual(market.desk.proofs?.find(id, proof)?.notes, [])
})

test('a note is kept beside the proof, and a proposal waits for the person', async (t) => {
  const { market, id, caseId } = await investigated(t)
  const proof = market.desk.proofs?.of(id).find((item) => item.caseId === caseId)
  assert.ok(proof)
  await market.go({ op: 'proof-annotate', id, proof: proof.id, text: `Visto ${hostile}` })
  const page = await market.get(`?view=mission-proof&id=${id}&case=${caseId}&proof=${proof.id}`)
  assert.match(page, /Visto &quot;&gt;&lt;img/)

  await market.go({ op: 'mission-proposal-create', id, kind: 'library', case: caseId })
  const waiting = await market.get(`?view=mission-delivery&id=${id}`)
  assert.match(waiting, /Aguarda você/)
  const fields = {
    op: 'mission-proposal-review',
    id,
    proposal: hiddenValue(waiting, 'proposal'),
    digest: /name="proposal"[^>]*><input type="hidden" name="digest" value="([^"]+)"/.exec(
      waiting,
    )?.[1],
  }
  assert.ok(fields.digest)
  await market.go({ ...fields, digest: fields.digest, text: 'Texto revisto', decision: 'accepted' })
  const decided = await market.get(`?view=mission-delivery&id=${id}`)
  assert.match(decided, /Aceita</)
  assert.match(decided, /Texto revisto/)
})

test('a correction is compared with the failure, on the evidence and on the delivery', async (t) => {
  const { market, id, caseId } = await investigated(t)
  const report = market.desk.publication(id, 'report')
  assert.ok(report)
  await market.go({ op: 'mission-approve', id: report.id, digest: report.digest })
  await market.go({ op: 'mission-install', id })
  const retest = idIn(await market.go({ op: 'mission-retest', id, expected: '2' }))
  await market.desk.idle()
  const after = await market.get(`?view=mission-proof&id=${retest}&case=${caseId}`)
  assert.match(after, /id="comparison"/)
  assert.ok(after.includes(`view=mission-proof&amp;id=${id}&amp;case=${caseId}`))
  const before = await market.get(`?view=mission-proof&id=${id}&case=${caseId}`)
  assert.ok(before.includes(`view=mission-proof&amp;id=${retest}&amp;case=${caseId}`))
  const delivery = await market.get(`?view=mission-delivery&id=${retest}`)
  assert.match(delivery, /Da versão 4\.18\.2 para a 4\.18\.3/)
  assert.match(delivery, /Corrigido</)
})

test('a permanent test is only accepted after it ran, and a proposal stays in its page', async (t) => {
  const { market, id, caseId } = await investigated(t)
  await market.go({ op: 'mission-proposal-create', id, kind: 'regression', case: caseId })
  const page = () => market.get(`?view=mission-delivery&id=${id}`)
  const waiting = await page()
  assert.match(waiting, /Execute o teste antes de aceitar/)
  assert.doesNotMatch(waiting, /value="accepted"/)
  const proposal = hiddenValue(waiting, 'proposal')
  const elsewhere = await market.post({ op: 'mission-proposal-rerun', id: 'other', proposal })
  assert.match(elsewhere.headers.get('location') ?? '', /notice=/)
  await market.go({ op: 'mission-proposal-rerun', id, proposal })
  assert.match(await page(), /value="accepted"/)
  const file = `${market.address}?view=delivery-file&proposal=${proposal}&id=`
  const exported = await fetch(file + id)
  assert.match(exported.headers.get('content-type') ?? '', /^application\/json/)
  assert.match(await exported.text(), /Nada foi aplicado/)
  assert.equal((await fetch(file + 'other')).status, 404)
})
