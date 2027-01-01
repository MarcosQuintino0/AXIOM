import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import type { Investigations } from '../../src/modules/axiom/investigate/desk.js'
import { shown } from '../../src/modules/axiom/views/investigate-evidence.js'
import { verdictTone } from '../../src/modules/axiom/views/investigate-parts.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import {
  deliver,
  deskHome,
  type Investigate,
  sampleReport,
  writeRecipe,
} from '../support/investigate-desk.js'

const deskOf = ({ investigations }: Workspace) => {
  assert.ok(investigations)
  return investigations
}
async function until(check: () => boolean) {
  for (let turn = 0; !check(); turn++) {
    assert.ok(turn < 500, 'the desk did not get there')
    await wait(5)
  }
}
const stateOf = (desk: Investigations, id: string) => desk.read(id)?.record.state
/** An investigation that only ends when it is cancelled. */
const endless: Investigate = (_request, { signal } = {}) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('stopped')), { once: true })
  })

test('a request goes to the engine with the product, its recipe and nothing of the tests', async (t) => {
  const { home, folder, space } = deskHome(t)
  const received: Parameters<Investigate>[0][] = []
  const work = space({
    investigate: {
      investigate: async (request, settings) => {
        received.push(request)
        settings?.onProgress?.('Subindo as versões do produto')
        return deliver(request, sampleReport())
      },
    },
  })
  const desk = deskOf(work)
  const id = desk.start({ request: '  procure bugs\r\nno carrinho ' })
  await until(() => !desk.working())
  const [request] = received
  assert.ok(request)
  assert.equal(request.request, 'procure bugs\nno carrinho')
  assert.deepEqual(request.sources, [{ name: 'loja/product', folder: join(folder, 'product') }])
  assert.equal(request.recipe, join(home, 'receitas', 'alpha'))
  assert.equal(request.saved, join(home, 'testes-guardados', 'alpha'))
  assert.equal(request.knowledge, undefined)
  assert.equal(request.output, join(home, 'investigacoes', 'alpha', id, 'parecer'))

  const reading = desk.read(id)
  assert.equal(reading?.record.state, 'done')
  assert.deepEqual(reading.record.outcome, {
    verdict: 'reprovar',
    name: 'Reprovado',
    summary: 'O total da compra sai menor do que deveria.',
    defects: 1,
    cautions: 0,
  })
  assert.deepEqual(
    reading.progress.map(({ text }) => text),
    ['Subindo as versões do produto'],
  )
  assert.equal(reading.report?.defects.length, 1)
})

test('only one works at a time in the computer, and the same request twice is one', async (t) => {
  const first = deskHome(t)
  const second = deskHome(t)
  let working = 0
  let most = 0
  const gates: (() => void)[] = []
  const investigate: Investigate = async (request) => {
    most = Math.max(most, ++working)
    await new Promise<void>((resolve) => gates.push(resolve))
    working--
    return deliver(request, sampleReport())
  }
  const spaces = [first, second].map(({ space }) => space({ investigate: { investigate } }))
  const [one, other] = spaces.map(deskOf)
  assert.ok(one && other)
  const earlier = one.start({ request: 'carrinho' })
  assert.equal(one.start({ request: 'carrinho' }), earlier)
  const later = other.start({ request: 'carrinho' })
  await until(() => gates.length === 1)
  assert.deepEqual([stateOf(one, earlier), stateOf(other, later)], ['running', 'waiting'])
  gates[0]?.()
  await until(() => gates.length === 2)
  assert.deepEqual([stateOf(one, earlier), stateOf(other, later)], ['done', 'running'])
  gates[1]?.()
  await until(() => !other.working())
  assert.equal(most, 1)
  assert.notEqual(one.start({ request: 'carrinho' }), earlier, 'a finished one can be repeated')
  await until(() => gates.length === 3)
  gates[2]?.()
  await until(() => !one.working())
})

test('a person cancels the one that works and the one that waits', async (t) => {
  const { space } = deskHome(t)
  const work = space({ investigate: { investigate: endless } })
  const desk = deskOf(work)
  const first = desk.start({ request: 'um' })
  const second = desk.start({ request: 'dois' })
  await until(() => stateOf(desk, first) === 'running')
  assert.equal(desk.cancel(second), true)
  assert.equal(stateOf(desk, second), 'cancelled')
  assert.equal(desk.cancel(first), true)
  assert.equal(stateOf(desk, first), 'stopping')
  assert.equal(desk.cancel(first), false)
  await until(() => !desk.working())
  assert.deepEqual([stateOf(desk, first), stateOf(desk, second)], ['cancelled', 'cancelled'])
  assert.equal(desk.cancel('20260101-000000-abcd'), false)
})

test('closing AXIOM in the middle leaves an interrupted record, also after a crash', async (t) => {
  const { home, space } = deskHome(t)
  const work = space({ investigate: { investigate: endless } })
  const id = deskOf(work).start({ request: 'um' })
  await until(() => stateOf(deskOf(work), id) === 'running')
  const path = join(home, 'investigacoes', 'alpha', id, 'pedido.json')
  const running = readFileSync(path, 'utf8')
  await deskOf(work).close()
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).state, 'interrupted')
  writeFileSync(path, running)
  const again = space()
  assert.deepEqual(
    deskOf(again)
      .list()
      .map(({ state }) => state),
    ['interrupted'],
  )
  const left = join(home, 'investigacoes', 'alpha', id, 'parecer', 'bancada')
  mkdirSync(left, { recursive: true })
  const other = { ...JSON.parse(running), owner: process.ppid }
  writeFileSync(path, JSON.stringify(other))
  const desk = deskOf(space({ investigate: { investigate: endless } }))
  assert.equal(stateOf(desk, id), 'running')
  desk.cancel(desk.start({ request: 'dois' }))
  assert.equal(existsSync(left), true)
  writeFileSync(path, running)
  desk.cancel(desk.start({ request: 'três' }))
  await desk.close()
  assert.equal(existsSync(left), false)
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).state, 'interrupted')
  // A finished one may also have left its copy, and it is still a finished one.
  mkdirSync(left, { recursive: true })
  writeFileSync(path, JSON.stringify({ ...JSON.parse(running), state: 'failed', error: 'Parou.' }))
  const last = deskOf(space({ investigate: { investigate: endless } }))
  last.cancel(last.start({ request: 'quatro' }))
  await last.close()
  assert.equal(existsSync(left), false)
  assert.equal(stateOf(last, id), 'failed')
})

test('an error of the engine is told and the next one still runs', async (t) => {
  const { space } = deskHome(t)
  const work = space({
    investigate: {
      investigate: async (request) => {
        if (request.request === 'quebra') throw new Error('A porta já está em uso.')
        return deliver(request, sampleReport({ verdict: 'aprovar', defects: [] }))
      },
    },
  })
  const desk = deskOf(work)
  const broken = desk.start({ request: 'quebra' })
  const fine = desk.start({ request: 'funciona' })
  await until(() => !desk.working())
  assert.deepEqual(
    [desk.read(broken)?.record.state, desk.read(broken)?.record.problem],
    ['failed', 'A porta já está em uso.'],
  )
  assert.equal(desk.read(fine)?.record.outcome?.name, 'Aprovado')
  assert.equal(desk.read(broken)?.report, undefined)
})

test('what is missing is said in words and nothing starts without it', (t) => {
  const { home, folder, space } = deskHome(t, false)
  const work = space({ allowAssistant: false })
  const desk = deskOf(work)
  rmSync(join(folder, 'product'), { recursive: true })
  const [recipe, code, agents, ...others] = desk.missing()
  assert.match(recipe ?? '', /Falta a receita[\s\S]*receitas\/alpha/)
  assert.match(code ?? '', /Falta a pasta do código/)
  assert.match(agents ?? '', /AXIOM_AGENTS=1/)
  assert.deepEqual(others, [])
  assert.throws(() => desk.start({ request: 'carrinho' }), /Falta a receita/)
  assert.throws(() => desk.start({ request: ' \n ' }), /Escreva o que você quer investigar/)
  assert.deepEqual(desk.list(), [])

  writeRecipe(home, 'alpha')
  assert.equal(desk.missing().length, 2)
  rmSync(join(home, 'receitas', 'alpha', 'apoio.mjs'))
  assert.match(desk.missing()[0] ?? '', /tem um erro[\s\S]*apoio\.mjs/)
})

test('only pictures and videos inside the evidence leave the folder', async (t) => {
  const { home, folder, space } = deskHome(t)
  const investigate: Investigate = async (request) => deliver(request, sampleReport())
  const work = space({ investigate: { investigate } })
  const desk = deskOf(work)
  const id = desk.start({ request: 'carrinho' })
  await until(() => !desk.working())
  const place = 'provas/001-total/total-mjs-entregue-1'
  assert.equal(desk.file(id, `${place}/marcada-3.png`)?.body.toString(), 'PICTURE')
  assert.equal(desk.file(id, `${place}/video-1-1.webm`)?.mime, 'video/webm')

  const output = join(home, 'investigacoes', 'alpha', id, 'parecer')
  writeFileSync(join(output, 'fora.png'), 'x')
  mkdirSync(join(folder, 'segredo'))
  writeFileSync(join(folder, 'segredo', 'tela-1.png'), 'x')
  symlinkSync(join(folder, 'segredo'), join(output, 'provas', 'atalho'), 'junction')
  for (const path of [
    'provas/registro.json',
    'parecer.json',
    'fora.png',
    'provas/../fora.png',
    'provas\\..\\fora.png',
    'provas/atalho/tela-1.png',
    `${place}/outra.png`,
    '/provas/tela.png',
  ])
    assert.equal(desk.file(id, path), undefined, path)
  for (const other of ['', '..', '../alpha', '20260101-000000-abcd'])
    assert.equal(desk.file(other, `${place}/marcada-3.png`), undefined)
})

test('a damaged file hides only itself', async (t) => {
  const { home, space } = deskHome(t)
  const investigate: Investigate = async (request) => deliver(request, sampleReport())
  const work = space({ investigate: { investigate } })
  const desk = deskOf(work)
  const ids = ['um', 'dois', 'três'].map((request) => desk.start({ request }))
  await until(() => !desk.working())
  const root = join(home, 'investigacoes', 'alpha')
  assert.equal(readdirSync(root).length, 3)
  const [first = '', second = '', third = ''] = ids
  writeFileSync(join(root, first, 'pedido.json'), '{"request":')
  writeFileSync(join(root, second, 'parecer', 'parecer.json'), '{"verdict":"aprovar"}')
  writeFileSync(join(root, second, 'andamento.jsonl'), '{"at":"x"\n')
  assert.deepEqual(
    desk
      .list()
      .map(({ id }) => id)
      .toSorted(),
    [second, third].toSorted(),
  )
  assert.equal(desk.read(first), undefined)
  assert.equal(desk.read(second)?.report, undefined)
  assert.deepEqual(desk.read(second)?.progress, [])
  assert.ok(desk.read(third)?.report)
})

test('the colour of a verdict asks for attention when something waits for a decision', () => {
  assert.equal(verdictTone('aprovar', 0, 0), 'pass')
  assert.equal(verdictTone('aprovar', 1, 0), 'warn')
  assert.equal(verdictTone('responder', 0, 2), 'warn')
  assert.equal(verdictTone('reprovar', 0, 1), 'fail')
  assert.equal(verdictTone('inconclusivo', 0, 0), 'warn')
})

test('recorded values are read by a person without losing what they are', () => {
  const values = [null, undefined, true, false, '', 0, 'a "b"', { total: 1 }].map(shown)
  assert.deepEqual(values, [
    'nada',
    'nada',
    'sim',
    'não',
    'texto vazio',
    '0',
    'a "b"',
    '{\n "total": 1\n}',
  ])
  assert.equal(shown('x'.repeat(700)).length, 601)
})
