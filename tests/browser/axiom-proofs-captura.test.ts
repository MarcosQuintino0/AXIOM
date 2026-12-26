import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { type Browser, chromium } from 'playwright'

import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { LabOperation, LabRequest } from '../../src/modules/axiom/missions/model.js'
import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import type { CaptureOptions, CaptureReport } from '../../src/modules/axiom/proofs/capture/model.js'

/** A real laboratory and one capture. `act` works like the tool of a scenario. */
async function openCapture(context: TestContext, extra: Partial<CaptureOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-captura-'))
  const laboratory = openLaboratory(join(root, 'lab'))
  context.after(() => {
    laboratory.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const folder = join(root, 'media')
  const version = extra.version ?? '4.18.2'
  if (version !== '4.18.2') laboratory.install('A', version)
  const capture = await beginCapture({
    folder,
    reader: laboratory.reader('A'),
    version,
    base: 'A',
    caseId: 'CT-06',
    role: 'executor',
    round: 1,
    purpose: 'check',
    pace: 0.1,
    ...extra,
  })
  const effects: string[] = []
  let number = 0
  const act = async (requests: LabRequest[], after?: () => Promise<void>) => {
    const operations = requests.map((item): LabOperation => ({ ...item, key: `chave-${++number}` }))
    const receipts = await capture.perform(operations, async () => {
      effects.push(...operations.map((operation) => operation.key))
      const settled = await Promise.all(operations.map((item) => laboratory.execute('A', item)))
      await after?.()
      return settled
    })
    return receipts[0]?.sale ?? ''
  }
  const sell = (cents = 15_000) =>
    act([{ kind: 'create-sale', cents, installments: 1, date: '2026-12-20' }])
  return { capture, laboratory, folder, effects, act, sell }
}

function checkFiles(folder: string, report: CaptureReport) {
  const files = report.media.map((item) => item.file).sort()
  assert.deepEqual(readdirSync(folder).sort(), files)
  for (const item of report.media) {
    const body = readFileSync(join(folder, item.file))
    assert.equal(body.length, item.bytes)
    assert.equal(createHash('sha256').update(body).digest('hex'), item.sha256)
    if (item.kind !== 'screenshot') continue
    assert.deepEqual([body.readUInt32BE(16), body.readUInt32BE(20)], [item.width, item.height])
  }
}

/** Play the video in a real browser and read its size, length and a frame near the end. */
async function playVideo(file: string) {
  const body = readFileSync(file)
  // A browser only moves inside a video when the server answers with parts of it.
  const server = createServer((request, response) => {
    const from = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
    const range = `bytes ${from}-${body.length - 1}/${body.length}`
    const headers = { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes' }
    response.writeHead(206, { ...headers, 'Content-Range': range }).end(body.subarray(from))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${address.port}/`)
    return await page.evaluate(async () => {
      const video = document.querySelector('video')
      if (!video) throw new Error('No video')
      video.muted = true
      await video.play()
      video.pause()
      const end = video.duration - 0.2
      await new Promise((resolve) => {
        video.addEventListener('seeked', resolve, { once: true })
        video.currentTime = end
      })
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        seconds: video.duration,
        reached: Math.abs(video.currentTime - end) < 0.5,
      }
    })
  } finally {
    await browser.close()
    server.close()
  }
}

/** Colour of one point of a screenshot. */
async function pixelOf(file: string, left: number, top: number) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const source = `data:image/png;base64,${readFileSync(file).toString('base64')}`
    return await page.evaluate(
      async ([address, x, y]) => {
        const image = new Image()
        image.src = address
        await image.decode()
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
        context?.drawImage(image, 0, 0)
        return [...(context?.getImageData(x, y, 1, 1).data ?? [])]
      },
      [source, left, top] as const,
    )
  } finally {
    await browser.close()
  }
}

test('one click sends two simultaneous cancellations and the recording shows both refunds', async (context) => {
  const { capture, laboratory, folder, effects, act, sell } = await openCapture(context, {
    round: 2,
    purpose: 'reproduction',
  })
  const sale = await sell()
  const cancel = { kind: 'cancel-sale', sale } as const
  await act([cancel, cancel])
  const report = await capture.finish({
    expected: '1 solicitação de R$ 150',
    observed: '2 solicitações de R$ 150',
    status: 'failed',
  })
  assert.deepEqual(report.gaps, [])
  assert.equal(report.status, 'recorded')
  assert.deepEqual(effects, ['chave-1', 'chave-2', 'chave-3'])
  const payment = laboratory.reader('A').sale(sale)?.payment ?? ''
  assert.equal(laboratory.reader('A').refunds(payment).length, 2)

  const [created, cancelled] = report.steps
  assert.equal(created?.before, undefined)
  assert.equal(created?.after?.balance, 15_000)
  assert.equal(cancelled?.before?.refunds.length, 0)
  assert.equal(cancelled?.after?.refunds.length, 2)
  const posts = cancelled?.exchanges.filter((exchange) => exchange.method === 'POST') ?? []
  assert.deepEqual(
    posts.map((exchange) => [exchange.path, exchange.status]),
    Array.from({ length: 2 }, () => [`/api/vendas/${sale}/cancelamento`, 200]),
  )
  const starts = posts.map((exchange) => Date.parse(exchange.started))
  const ends = posts.map((exchange) => Date.parse(exchange.started) + exchange.ms)
  assert.ok(Math.max(...starts) <= Math.min(...ends), 'the requests overlap')
  // The page was read again after the effect, and it shows what the laboratory recorded.
  assert.equal(cancelled?.exchanges.at(-1)?.response.estornos, 2)

  checkFiles(folder, report)
  // The caption keeps its dark bar under the security policy of the product page. It stays at the
  // top, because the controls of a video player cover the bottom.
  const result = join(folder, 'passo-02-resultado.png')
  const [caption, bottom] = await Promise.all([pixelOf(result, 10, 10), pixelOf(result, 10, 710)])
  assert.deepEqual(caption, [17, 27, 23, 255])
  assert.deepEqual(bottom, [243, 246, 244, 255])
  const video = await playVideo(join(folder, 'video.webm'))
  assert.deepEqual([video.width, video.height, video.reached], [1280, 720, true])
  assert.ok(video.seconds > 2 && video.seconds < 60, String(video.seconds))
  for (const step of report.steps) assert.ok((step.videoMs ?? Infinity) < video.seconds * 1000)
  const trace = readFileSync(join(folder, 'trace.json'), 'utf8')
  assert.doesNotMatch(trace, /chave-\d|x-captura|envio|127\.0\.0\.1/)
})

test('the corrected version shows a single refund for the same click', async (context) => {
  const { capture, act, sell } = await openCapture(context, { version: '4.18.3', video: false })
  const cancel = { kind: 'cancel-sale', sale: await sell() } as const
  await act([cancel, cancel])
  const report = await capture.finish()
  assert.equal(report.steps[1]?.after?.refunds.length, 1)
  assert.equal(report.steps[1]?.shown, true)
  assert.equal(report.status, 'partial')
  assert.match(report.gaps.join(' '), /vídeo está desligado/)
})

test('a browser that dies during the effect never repeats it', async (context) => {
  let browser: Browser | undefined
  const { capture, laboratory, folder, effects, act, sell } = await openCapture(context, {
    openBrowser: async () => (browser = await chromium.launch()),
  })
  const sale = await sell()
  await act([{ kind: 'cancel-sale', sale }], async () => browser?.close())
  await act([{ kind: 'send-receipt', sale }])
  const report = await capture.finish()
  assert.deepEqual(effects, ['chave-1', 'chave-2', 'chave-3'])
  const reader = laboratory.reader('A')
  assert.equal(reader.refunds(reader.sale(sale)?.payment ?? '').length, 1)
  assert.equal(reader.receipts(sale).length, 1)
  assert.deepEqual(
    report.steps.map((step) => step.shown),
    [true, false, false],
  )
  assert.equal(report.status, 'partial')
  assert.match(report.gaps.join(' '), /interrompida/)
  checkFiles(folder, report)
})

test('the page repeats the search of the test and hides private text', async (context) => {
  const { capture, act, sell } = await openCapture(context, { video: false })
  const sale = await sell()
  await act([{ kind: 'edit-note', sale, note: 'Pedido da Loja Sul' }])
  assert.equal(capture.reader.search('loja sul').length, 0)
  capture.reader.salesBetween('2026-12-20', '2026-12-20')
  await act([{ kind: 'edit-note', sale, note: 'senha: abacate' }])
  const report = await capture.finish()
  const found = report.steps.slice(-2).map((step) => step.exchanges.at(-1))
  assert.deepEqual(found[0]?.request, { busca: 'loja sul' })
  assert.equal(found[0]?.response.encontradas, 0)
  assert.equal(found[1]?.response.encontradas, 1)
  assert.equal(report.steps[2]?.shown, true)
  assert.match(report.gaps.join(' '), /texto do teste foi ocultado/)
  assert.doesNotMatch(JSON.stringify(report), /abacate/)
})

test('a lost answer reaches the engine and the page shows that the effect happened', async (context) => {
  const { capture, act, sell } = await openCapture(context, { video: false })
  const sale = await sell()
  const lost = new Error('lost')
  await assert.rejects(
    act([{ kind: 'cancel-sale', sale }], () => Promise.reject(lost)),
    (error) => error === lost,
  )
  const report = await capture.finish()
  const step = report.steps[1]
  assert.equal(step?.exchanges.find((exchange) => exchange.method === 'POST')?.status, 502)
  assert.equal(step?.after?.state, 'cancelled')
  assert.equal(step?.shown, true)
})

test('the page cannot reach any other address, and an abort closes the browser', async (context) => {
  let visits = 0
  const outside = createServer((_request, response) => {
    visits++
    response.end()
  })
  await new Promise<void>((resolve) => outside.listen(0, '127.0.0.1', resolve))
  context.after(() => outside.close())
  const address = outside.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}/`
  let browser: Browser | undefined
  const stop = new AbortController()
  const { capture, effects, sell } = await openCapture(context, {
    signal: stop.signal,
    openBrowser: async () => (browser = await chromium.launch()),
  })
  const page = browser?.contexts()[0]?.pages()[0]
  assert.ok(page)
  await assert.rejects(page.goto(url))
  await page.goBack().catch(() => undefined)
  assert.equal(visits, 0)
  stop.abort()
  await sell()
  const report = await capture.finish()
  assert.deepEqual(effects, ['chave-1'])
  assert.equal(report.steps[0]?.shown, false)
  assert.equal(browser?.isConnected(), false)
})

test('a protected query cannot borrow the later search recording', async (context) => {
  const { capture, sell } = await openCapture(context, { video: true })
  await sell()
  capture.reader.search('senha: melancia')
  capture.reader.search('sem correspondência')
  const report = await capture.finish()
  const queries = report.steps.filter((item) => item.kind === 'search')
  assert.equal(queries.length, 2)
  assert.equal(queries[0]?.shown, false)
  assert.equal(queries[0]?.videoMs, undefined)
  assert.equal(typeof queries[1]?.videoMs, 'number')
  assert.equal(queries[0]?.exchanges.length, 0)
  assert.equal(queries[1]?.shown, true)
  assert.deepEqual(queries[1]?.exchanges.at(-1)?.request, { busca: 'sem correspondência' })
  assert.doesNotMatch(JSON.stringify(report), /melancia/)
})
