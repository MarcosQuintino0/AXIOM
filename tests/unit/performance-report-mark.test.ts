import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import { markLabel, markScreens } from '../../src/modules/performance/report/annotate.js'
import { type Gray, layout } from '../../src/modules/performance/report/mark-layout.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { oneVisit, pair } from '../support/performance-mark.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreen,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

/** The 1x1 print of the fixtures, so a mark that fits it covers that pixel. */
const FITS = { x: 0, y: 0, largura: 1, altura: 1 }

function mission(t: TestContext, mark?: unknown) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-mark-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const built = fictitiousMission(root)
  writeFileSync(built.findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(built.loaded.dir)
  if (mark !== undefined)
    recordScreen(built.loaded.dir, {
      id: 'pedidos-antes',
      local: true,
      version: 'original',
      times: [610, 640, 598],
      mark,
    })
  return () => loadModel(built.loaded, built.findings)
}

test('a record with or without a mark inside the print is accepted', async (t) => {
  const marked = await mission(t, FITS)()
  assert.deepEqual(marked.achados[0]?.telas.antes?.tela.marca, FITS)
  const old = await mission(t)()
  assert.equal(old.achados[0]?.telas.antes?.tela.marca, undefined)
  assert.deepEqual(await markScreens(old, () => assert.fail('no browser is needed')), [])
})

test('a mark that is not a set of numbers inside the print is refused', async (t) => {
  const broken: unknown[] = [
    { ...FITS, x: -1 },
    { ...FITS, largura: 2 },
    { ...FITS, altura: 0 },
    { ...FITS, y: 1 },
    { ...FITS, x: '0' },
    { x: 0, y: 0 },
    'marca',
  ]
  for (const mark of broken) await assert.rejects(mission(t, mark)(), /telas\/pedidos-antes/)
})

test('when the circle cannot be drawn the original print stays and the command says so', async (t) => {
  const model = await mission(t, FITS)()
  const original = model.achados[0]?.telas.antes?.rede.dados
  const warnings = await markScreens(model, () => Promise.reject(new Error('sem navegador')))
  assert.match(warnings.join(), /sem o círculo sobre o tempo.*sem navegador/)
  assert.equal(model.achados[0]?.telas.antes?.rede.dados, original)
  assert.equal(model.achados[0]?.telas.antes?.redeOriginal, undefined)
})

test('the gain is only written after the change, when it is positive once rounded', () => {
  assert.deepEqual(markLabel(pair(129, 62), 'antes', 'comprovado'), {
    texto: 'Antes: 129 ms',
    cor: '#ffb020',
  })
  assert.deepEqual(markLabel(pair(129, 62), 'depois', 'comprovado'), {
    texto: 'Depois: 62 ms, 67 ms a menos',
    cor: '#3ee0b0',
  })
  for (const [before, after] of [
    [62, 62],
    [62.4, 61.6],
    [62, 129],
  ] as const) {
    const label = markLabel(pair(before, after), 'depois', 'comprovado')
    assert.equal(label.texto, `Depois: ${Math.round(after)} ms`)
    assert.equal(label.cor, '#ffb020')
  }
})

test('only a proven finding has its gain written and painted as success', () => {
  for (const situacao of ['promissor', 'inconclusivo', 'descartado', 'hipotese'] as const)
    assert.deepEqual(markLabel(pair(129, 62), 'depois', situacao), {
      texto: 'Depois: 62 ms',
      cor: '#ffb020',
    })
  assert.equal(markLabel(pair(129, 62), 'depois', 'comprovado').cor, '#3ee0b0')
})

test('without a comparable print of before only the time is written', () => {
  const after = oneVisit(62, { versao: 'alterada' })
  assert.equal(markLabel({ depois: after }, 'depois', 'comprovado').texto, 'Depois: 62 ms')
  const shared = oneVisit(62, { local: false, versao: null, ambiente: 'RLS' })
  const local = { antes: oneVisit(129), ambiente_depois: shared }
  assert.equal(markLabel(local, 'ambiente_depois', 'comprovado').texto, 'Depois: 62 ms')
  const before = oneVisit(129, { local: false, versao: null, ambiente: 'RLS' })
  const both = { ambiente_antes: before, ambiente_depois: shared }
  assert.match(markLabel(both, 'ambiente_depois', 'comprovado').texto, /67 ms a menos/)
  const other = oneVisit(129, {
    visitas: [{ endereco: 'http://127.0.0.1:1/orders?size=10', status: 200, tempo_ms: 129 }],
  })
  assert.equal(
    markLabel({ antes: other, depois: after }, 'depois', 'comprovado').texto,
    'Depois: 62 ms',
  )
})

/** A blank print with writing (short strokes, unlike grid lines) in the given rows. */
function print(largura: number, altura: number, written: [number, number][] = []): Gray {
  const pixels = new Uint8Array(largura * altura).fill(40)
  for (const [top, bottom] of written)
    for (let row = top; row < bottom; row++)
      if (row % 12 < 8)
        for (let column = 0; column < largura; column += 6) pixels[row * largura + column] = 220
  return { largura, altura, pixels }
}

test('the text goes to the free area below the row and never over writing', () => {
  const mark = { x: 1040, y: 192, largura: 40, altura: 14 }
  const drawing = layout(print(1100, 300, [[275, 295]]), mark, 220)
  assert.ok(drawing.curva)
  assert.ok(drawing.texto.y > 206 && drawing.texto.y < 265, String(drawing.texto.y))
  assert.ok(drawing.texto.x + 220 < 1040)
  assert.deepEqual(drawing.margem, { esquerda: 0, topo: 0, direita: 0, base: 0 })
})

test('with no free area the text goes to a new strip under the print', () => {
  const mark = { x: 1040, y: 192, largura: 40, altura: 14 }
  const drawing = layout(print(1100, 300, [[210, 300]]), mark, 220)
  assert.equal(drawing.curva, null)
  assert.ok(drawing.texto.y > 300)
  assert.ok(drawing.margem.base > 0)
})

test('a mark at the edges gets background around the print instead of leaving it', () => {
  for (const mark of [
    { x: 1096, y: 286, largura: 4, altura: 14 },
    { x: 0, y: 0, largura: 40, altura: 14 },
  ]) {
    const drawing = layout(print(1100, 300), mark, 220)
    const { elipse, margem, texto, fonte } = drawing
    assert.ok(elipse.cx - elipse.rx >= -margem.esquerda)
    assert.ok(elipse.cx + elipse.rx <= 1100 + margem.direita)
    assert.ok(elipse.cy - elipse.ry >= -margem.topo)
    assert.ok(elipse.cy + elipse.ry <= 300 + margem.base)
    assert.ok(texto.x >= -margem.esquerda && texto.x + 220 <= 1100 + margem.direita)
    assert.ok(texto.y + fonte / 2 <= 300 + margem.base)
  }
})

test('the sizes follow the scale of the print', () => {
  const small = layout(print(1100, 300), { x: 1040, y: 192, largura: 40, altura: 14 }, 220)
  const large = layout(print(2200, 600), { x: 2080, y: 384, largura: 80, altura: 28 }, 440)
  assert.equal(large.fonte, small.fonte * 2)
  assert.ok(large.curva)
})

test('the text never sits on the line of another request, even over its empty cells', () => {
  const gray = print(1100, 300)
  // Another row of the list, with writing only at its left end.
  for (let row = 225; row < 237; row++)
    for (let column = 20; column < 200; column += 6) gray.pixels[row * 1100 + column] = 220
  const drawing = layout(gray, { x: 1040, y: 192, largura: 40, altura: 14 }, 150)
  const half = drawing.fonte / 2
  assert.ok(drawing.texto.y + half <= 225 || drawing.texto.y - half >= 237, `${drawing.texto.y}`)
})
