import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import { briefOf } from '../../src/modules/axiom/coverage/brief.js'
import {
  choose,
  confirmRule,
  decide,
  keepQuestion,
  linkTest,
  postpone,
  requestAutomation,
} from '../../src/modules/axiom/coverage/choices.js'
import type { Coverage, CoverageOptions } from '../../src/modules/axiom/coverage/engine.js'
import { markerOf, sourceGroups } from '../../src/modules/axiom/coverage/model.js'
import {
  layerMeasure,
  moduleMeasure,
  percentText,
  productMeasure,
  statusOf,
} from '../../src/modules/axiom/coverage/numbers.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { contract, manual, openShop, sandbox } from '../support/coverage-product.js'

const opened = (space: Workspace): Coverage => {
  assert.ok(space.coverage)
  return space.coverage
}
async function shop(t: TestContext, options: CoverageOptions & { allowed?: boolean } = {}) {
  const box = sandbox()
  const space = openShop(box, options)
  const state = { space }
  t.after(async () => {
    await state.space.close()
    box.dispose()
  })
  const map = opened(space)
  await map.start({ version: '2.4.0', picked: [...sourceGroups] })
  return {
    box,
    map,
    /** Close and open again, as when the panel restarts. */
    async restart() {
      await state.space.close()
      state.space = openShop(box, options)
      const next = opened(state.space)
      await next.visit()
      return next
    },
  }
}
const titled = (map: Coverage, title: string) => {
  const item = map.need().cases.find((entry) => entry.title.includes(title))
  assert.ok(item, title)
  return item
}
const statusIn = (map: Coverage, id: string) => {
  const item = map.caseOf(id)
  assert.ok(item)
  return statusOf(map.need(), map.tests, item)
}
const settled = async (map: Coverage) => {
  const end = Date.now() + 5000
  while (map.update.running && Date.now() < end) await new Promise((done) => setTimeout(done, 5))
  await map.visit()
}
const spec = (...titles: string[]) =>
  titles.map((title) => `test(${JSON.stringify(title)}, () => { expect(1).toBe(1) })`).join('\n')

test('the choices of the person survive a restart and stay in their version', async (t) => {
  const { map, restart } = await shop(t)
  const limit = titled(map, 'no máximo')
  const kept = titled(map, 'Reabrir o pedido')
  choose(map, limit.id, true)
  assert.equal(postpone(map, kept.id), true)
  const question = titled(map, 'Qual é a regra para Visão geral?')
  assert.equal(keepQuestion(map, question.id), true)
  assert.throws(() => choose(map, question.id, true), /não pode ser selecionado/)

  const again = await restart()
  assert.deepEqual([again.need().plan, again.need().later], [[limit.id], [kept.id]])
  assert.deepEqual(again.need().asked, [question.id])
  assert.deepEqual(again.check.changes, [])

  await again.start({ version: '2.5.0', picked: ['frontend', 'documents'] })
  assert.deepEqual(again.need().plan, [])
  assert.equal(layerMeasure(again.report, 'backend').percent, null)
  assert.equal(percentText(layerMeasure(again.report, 'backend')), '—')
  again.open('2.4.0')
  assert.deepEqual(again.need().plan, [limit.id])
  assert.deepEqual(again.versions.toSorted(), ['2.4.0', '2.5.0'])
})

test('a map needs a version, a main source and something to show', async (t) => {
  const { map, box } = await shop(t)
  await assert.rejects(map.start({ version: ' ', picked: ['frontend'] }), /versão/)
  await assert.rejects(map.start({ version: '3', picked: ['documents'] }), /frontend ou o contrato/)
  box.remove('web', 'index.html')
  await assert.rejects(map.start({ version: '3', picked: ['frontend'] }), /Nenhuma tela/)
  assert.equal(map.need().version, '2.4.0')
})

test('only a mark or a confirmed link counts, a failure counts and a question does not', async (t) => {
  const { map, box } = await shop(t)
  const limit = titled(map, 'no máximo')
  const kept = titled(map, 'Reabrir o pedido')
  const before = productMeasure(map.report)
  assert.equal(before.covered, 0)
  assert.equal(percentText(before), '0%')
  assert.ok(before.questions > 0)

  const plain = 'Reabrir o pedido mantém desconto gravado'
  box.write('qa', 'specs/pedidos.spec.ts', spec(`${markerOf(limit.id)} limite de desconto`, plain))
  box.write(
    'qa',
    'junit.xml',
    `<testsuites><testsuite><testcase classname="specs/pedidos.spec.ts" name="Pedidos › ${markerOf(limit.id)} limite de desconto"><failure message="esperava R$ 50,00"/></testcase></testsuite></testsuites>`,
  )
  await map.visit()
  assert.deepEqual(
    map.check.changes.map(({ group, kind }) => [group, kind]),
    [['tests', 'added']],
  )
  assert.equal(productMeasure(map.report).covered, 0, 'the map shows the previous reading')
  await map.refresh()
  assert.equal(statusIn(map, limit.id), 'failed')
  assert.equal(statusIn(map, kept.id), 'suggestion')
  const orders = moduleMeasure(map.report, 'frontend', 'Pedidos')
  assert.deepEqual([orders.covered, orders.eligible, orders.percent], [1, 2, 50])

  linkTest(map, {
    id: kept.id,
    file: 'demo/loja-testes:specs/pedidos.spec.ts',
    title: plain,
    accepted: true,
  })
  assert.equal(moduleMeasure(map.report, 'frontend', 'Pedidos').percent, 100)
  const all = productMeasure(map.report)
  assert.equal(all.eligible, before.eligible)
  assert.equal(all.questions, before.questions)
})

test('skipped tests and files without a comparison are not automation', async (t) => {
  const { map, box } = await shop(t)
  const limit = titled(map, 'no máximo')
  const kept = titled(map, 'Reabrir o pedido')
  box.write(
    'qa',
    'a.spec.ts',
    `test.skip(${JSON.stringify(markerOf(limit.id) + ' a')}, () => { expect(1).toBe(1) })`,
  )
  box.write('qa', 'b.spec.ts', `test(${JSON.stringify(markerOf(kept.id) + ' b')}, () => {})`)
  await map.refresh()
  assert.equal(productMeasure(map.report).covered, 0)
})

test('a changed source is announced only when its kind is watched', async (t) => {
  const { map, box } = await shop(t)
  await map.visit()
  assert.deepEqual(map.announced, [])
  box.write('web', 'docs/manual.md', manual.replaceAll('\n', '\r\n'))
  await map.visit()
  assert.deepEqual(map.check.changes, [], 'line endings are not a change')
  box.write('web', 'docs/manual.md', manual.replace('50,00', '60,00'))
  await map.visit()
  assert.deepEqual(
    map.announced.map(({ title, group, kind }) => [title, group, kind]),
    [['docs/manual.md', 'rules', 'changed']],
  )
  map.setWatch(['tests'])
  assert.deepEqual(map.announced, [])
  assert.equal(map.check.changes.length, 1)
  box.write('web', 'package.json', JSON.stringify({ version: '2.5.0' }))
  await map.visit()
  assert.equal(map.check.version, '2.5.0')
})

test('a new text keeps the confirmed expectation until the person decides', async (t) => {
  const { map, box, restart } = await shop(t)
  const limit = titled(map, 'no máximo')
  const next = manual.replace('50,00', '60,00')
  box.write('web', 'docs/manual.md', next)
  await map.refresh()
  assert.equal(map.pending.length, 1)
  assert.match(map.caseOf(limit.id)?.expected ?? '', /50,00/)
  assert.equal(statusIn(map, limit.id), 'review')
  assert.throws(() => choose(map, limit.id, true), /não pode ser selecionado/)

  const first = map.pending[0]
  assert.ok(first)
  decide(map, [first.id], false)
  await map.refresh()
  assert.deepEqual(map.pending, [], 'the same proposal is not raised again')
  assert.match(map.caseOf(limit.id)?.expected ?? '', /50,00/)

  box.write('web', 'docs/manual.md', manual.replace('50,00', '70,00'))
  const again = await restart()
  await again.refresh()
  const second = again.pending[0]
  assert.ok(second)
  decide(again, [second.id], true)
  assert.match(again.caseOf(limit.id)?.expected ?? '', /70,00/)
  await again.refresh()
  assert.deepEqual(again.pending, [])
  assert.equal(again.need().cases.filter((item) => item.title.includes('no máximo')).length, 1)
})

test('an accepted change takes the credit of old tests until their file changes', async (t) => {
  const { map, box } = await shop(t)
  const above = titled(map, 'desconto · Acima do máximo')
  const path = 'api.spec.ts'
  box.write('qa', path, spec(`${markerOf(above.id)} acima`))
  await map.refresh()
  assert.equal(layerMeasure(map.report, 'backend').covered, 1)
  const changed = JSON.stringify(contract, undefined, 2).replace('5000', '6000')
  box.write('web', 'docs/openapi.json', changed)
  await map.refresh()
  assert.equal(layerMeasure(map.report, 'backend').covered, 1, 'still the confirmed rule')
  assert.equal(map.pending.length, 1)
  decide(map, [map.pending[0]?.id ?? ''], true)
  assert.match(map.caseOf(above.id)?.steps.join(' ') ?? '', /6001/)
  assert.equal(layerMeasure(map.report, 'backend').covered, 0)
  box.write('qa', path, spec(`${markerOf(above.id)} acima de 6000`))
  await map.refresh()
  assert.equal(layerMeasure(map.report, 'backend').covered, 1)
})

test('a folder or a contract that fails keeps the last map', async (t) => {
  const { map, box } = await shop(t)
  const { length } = map.need().cases
  box.write('web', 'docs/openapi.json', '{')
  await map.refresh()
  assert.equal(map.need().cases.length, length)
  assert.deepEqual(map.pending, [])
  assert.ok(map.need().gaps.length)
  assert.ok(map.need().areas.every((area) => !area.gone))
})

test('a damaged record is reported and never replaced', async (t) => {
  const { map, box, restart } = await shop(t)
  assert.ok(map.need())
  const file = join(box.folder, 'home', 'axiom.db')
  const db = new DatabaseSync(file)
  db.exec("UPDATE coverage_maps SET body='{}'")
  db.close()
  const again = await restart()
  assert.equal(again.damaged, true)
  assert.equal(again.map, undefined)
  await assert.rejects(again.start({ version: '2.4.0', picked: ['frontend'] }), /Nada foi apagado/)
})

test('a request carries everything that the automation needs and nothing is counted', async (t) => {
  const { map } = await shop(t)
  assert.throws(() => requestAutomation(map), /Selecione/)
  const limit = titled(map, 'no máximo')
  const above = titled(map, 'desconto · Acima do máximo')
  choose(map, limit.id, true)
  choose(map, above.id, true)
  const id = requestAutomation(map)
  const [request] = map.need().requests
  assert.equal(request?.id, id)
  assert.deepEqual(map.need().plan, [])
  const text = briefOf('Loja Teste', map.need(), request)
  for (const part of [markerOf(limit.id), markerOf(above.id), '5001', 'manual.md, linha 5'])
    assert.ok(text.includes(part), part)
  assert.match(text, /qa-automatizar-tela.*qa-automatizar-api/)
  assert.equal(productMeasure(map.report).covered, 0)
})

test('a confirmed question becomes a case and survives the next reading', async (t) => {
  const { map } = await shop(t)
  const question = titled(map, 'Qual é a regra para Visão geral?')
  assert.throws(() => confirmRule(map, question.id, { expected: 'x', source: '' }), /de onde veio/)
  const id = confirmRule(map, question.id, {
    ...{ expected: 'Mostrar o total do dia.', source: 'Reunião de produto' },
  })
  await map.refresh()
  assert.equal(map.caseOf(id)?.expected, 'Mostrar o total do dia.')
  assert.equal(statusIn(map, id), 'suggestion')
  assert.ok(
    !map.need().cases.some((item) => item.title.includes('Qual é a regra para Visão geral')),
  )
})

interface Asked {
  sources: { id: string; text: string }[]
  areas: { id: string; name: string }[]
  known: { id: string; title: string }[]
  tests: { file: string; title: string }[]
}
/** An agent with a fixed answer, which records what it received. */
function fakeAgent(answer: (asked: Asked) => unknown) {
  const calls: Asked[] = []
  const agent = async (call: AgentCall) => {
    // type rationale: the context is the JSON that the module under test wrote.
    const asked = JSON.parse(call.context) as Asked
    calls.push(asked)
    return {
      ...{ answer: answer(asked), text: '', remark: '', model: 'fake', session: '' },
      ...{ durationMs: 1, costUsd: undefined },
    }
  }
  return { calls, agent }
}
const empty = { cases: [], questions: [], links: [], findings: [] }

test('the agent only runs on request and its suggestions need a literal quote', async (t) => {
  const quote = 'A equipe atende em horário comercial.'
  const { calls, agent } = fakeAgent(({ areas, sources }) => {
    const area = areas.find((item) => item.name === 'Pedidos')?.id
    const source = sources.find((item) => item.id.endsWith('manual.md'))?.id
    const found = { area, why: 'x', steps: ['Abra Pedidos.'], source, risk: 'low' }
    return {
      ...empty,
      cases: [
        { ...found, title: 'Atender no horário', expected: 'Atende em horário comercial.', quote },
        { ...found, title: 'Atender no horário', expected: 'Atende em horário comercial.', quote },
        { ...found, title: 'Fechar às 18h', expected: 'Fecha às 18:00.', quote },
        {
          ...found,
          title: 'Frase inventada',
          expected: 'x',
          quote: 'Esta frase não existe no manual.',
        },
        { ...found, area: 'a-outra', title: 'Área inventada', expected: 'x', quote },
      ],
    }
  })
  const { map, box } = await shop(t, { allowed: true, agents: { claude: agent } })
  await map.visit()
  await map.refresh()
  assert.equal(calls.length, 0)
  map.update.start('claude')
  assert.throws(() => map.update.start('claude'), /já está sendo/)
  await settled(map)
  assert.equal(map.need().update?.status, 'done')
  assert.equal(calls.length, 1)
  assert.ok(!JSON.stringify(calls[0]?.sources).includes('openapi'))
  const added = map.need().cases.filter((item) => item.origin === 'agent')
  assert.deepEqual(
    added.map(({ title, state, expected }) => [title, state, expected]),
    [
      ['Atender no horário', 'defined', 'Atende em horário comercial.'],
      ['Fechar às 18h', 'question', ''],
    ],
  )
  assert.match(map.need().history[0]?.impact ?? '', /3 sugestões|2 sugestões/)

  // Nothing changed, so the second click has nothing to send.
  map.update.start('claude')
  await settled(map)
  assert.equal(calls.length, 1)
  assert.match(map.need().history[0]?.summary ?? '', /Nenhuma fonte nova/)
  assert.equal(map.need().cases.filter((item) => item.origin === 'agent').length, 2)

  box.write('web', 'docs/manual.md', manual.replace('50,00', '60,00'))
  map.update.start('claude')
  await settled(map)
  assert.deepEqual(
    calls[1]?.sources.map((item) => item.id),
    ['demo/loja:docs/manual.md'],
    'only the changed source goes to the agent',
  )
  assert.equal(map.pending.length, 1)
})

test('a link from the agent is a hint until the person confirms it', async (t) => {
  const { agent } = fakeAgent(({ known, tests }) => ({
    ...empty,
    links: [
      { case: known.find((item) => item.title.includes('no máximo'))?.id, ...tests[0] },
      { case: 'c-nada', ...tests[0] },
    ],
  }))
  const { map, box } = await shop(t, { allowed: true, agents: { codex: agent } })
  box.write('qa', 'x.spec.ts', spec('teto do abatimento'))
  map.update.start('codex')
  await settled(map)
  assert.equal(map.need().links[0]?.status, 'suggested')
  assert.equal(productMeasure(map.report).covered, 0)
})

test('failures, bad answers and cancelling keep the previous map', async (t) => {
  let mode = 'fail'
  const agent = async (_call: AgentCall, signal: AbortSignal) => {
    if (mode === 'fail') throw new Error('C:/segredo/caminho')
    if (mode === 'wait')
      await new Promise((_done, reject) =>
        signal.addEventListener('abort', () => reject(new Error('stop'))),
      )
    return {
      ...{ answer: 'texto', text: '', remark: '', model: 'fake', session: '' },
      ...{ durationMs: 1, costUsd: undefined },
    }
  }
  const { map, restart } = await shop(t, { allowed: true, agents: { claude: agent } })
  const cases = JSON.stringify(map.need().cases)
  const run = async (next: string, status: string) => {
    mode = next
    map.update.start('claude')
    if (next === 'wait') {
      await assert.rejects(map.refresh(), /Espere a atualização/)
      map.update.cancel()
    }
    await settled(map)
    const { update } = map.need()
    assert.equal(update?.status, status)
    assert.match(update.problem, /preservado/)
    assert.ok(!update.problem.includes('segredo'))
    assert.equal(JSON.stringify(map.need().cases), cases)
    assert.equal(map.need().history[0]?.summary, update.problem)
  }
  await run('fail', 'failed')
  await run('answer', 'failed')
  await run('wait', 'cancelled')
  const last = map.need().update
  assert.ok(last)
  map.need().update = { ...last, status: 'running' }
  map.save()
  const again = await restart()
  assert.equal(again.need().update?.status, 'interrupted')
})

test('without permission no agent starts and nothing is simulated', async (t) => {
  const { calls, agent } = fakeAgent(() => empty)
  const { map } = await shop(t, { agents: { claude: agent } })
  assert.throws(() => map.update.start('claude'), /IA está desligada/)
  assert.equal(calls.length, 0)
  assert.equal(map.need().update, undefined)
})
