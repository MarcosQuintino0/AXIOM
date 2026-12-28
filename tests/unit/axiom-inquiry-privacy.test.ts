import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Agent, AgentCall } from '../../src/modules/axiom/claude-agent.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import type { Board, ItemRecord, TicketDetails } from '../../src/modules/axiom/zoho/board-model.js'
import { consentOf, mustStayLocal } from '../../src/modules/axiom/zoho/queue-consent.js'
import { Inquiry } from '../../src/modules/axiom/zoho/queue-inquiry.js'
import { planOf } from '../../src/modules/axiom/zoho/queue-plan.js'

const base = 'http://127.0.0.1:9'
const request = 'Conferir se a cobrança respeita a regra combinada'
const childText = 'Relato sintético guardado apenas no subitem'
const board: Board = {
  team: { id: '7001', name: 'Equipe Demo', workspace: 'equipedemo' },
  project: { id: '8001', name: 'Loja Demo', number: 12 },
  prefix: 'DEMO',
  sprint: '9001',
  backlog: { id: '101', name: 'Backlog homologação' },
  active: { id: '102', name: 'Em Homologação' },
}
const record = (id: string, number: number, title: string, description: string): ItemRecord => ({
  ...{ id, number, code: `DEMO-I${number}`, title, description },
  ...{ status: board.active, type: 'Bug', owners: [], parent: '', url: '' },
  ...{ images: [], comments: [], attachments: [], gaps: [] },
})
const comment = (text: string) => ({ id: '1', author: 'Ana Exemplo', date: '', text })
const ago = (milliseconds: number) => new Date(Date.now() - milliseconds).toISOString()

/** Panel with a synthetic queue. `zoho` is what the next reading of the service will bring. */
function panel(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-inquiry-privacy-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const checks = [
    { name: 'Total', path: '/total', field: 'value', expected: '90' },
    { name: 'Taxa', path: '/fee', field: 'value', expected: '90' },
  ]
  const authorize = (text = request, limit = 1) => {
    const ticket = {
      ...{ item: '3010', number: 301, criteria: ['O total respeita o teto'], checks },
      version: { path: '/version', field: 'version', expected: 'api-15' },
      assistant: { request: text, limit, synthetic: true },
    }
    const product = { id: 'alpha', project: board.project.id, base, tickets: [ticket] }
    writeFileSync(
      join(folder, 'verifications.json'),
      JSON.stringify({ schema: 1, products: [product] }),
    )
  }
  authorize()

  const zoho = { comments: [comment('Primeiro comentário sintético do chamado')], readings: 0 }
  const detailsNow = (): TicketDetails => ({
    ...record('3010', 301, 'Cobrança errada no fechamento mensal', 'Descrição sintética do caso'),
    comments: zoho.comments,
    children: [record('3120', 312, 'Subitem', childText)],
    ...{ releases: 0, pastVersion: undefined, readAt: ago(0) },
  })
  let details = detailsNow()
  const queue = {
    board,
    problem: '',
    reading: { tickets: [], partial: false, readAt: ago(0) },
    ticket: (id: string) => (id === details.id ? details : undefined),
    detail: () => ({ details, busy: false }),
    refresh: async () => {
      queue.reading = { ...queue.reading, readAt: ago(0) }
    },
    open: async () => {
      zoho.readings++
      details = detailsNow()
    },
  }
  const space = {
    product: { id: 'alpha', name: 'Alpha', base, repositories: [] },
    options: { folder, demo: false, allowAssistant: true, delay: 0 },
    zoho: { status: () => ({ state: 'connected' }) },
    zohoPending: false,
    queue,
  } as unknown as Workspace
  /** The last reading becomes older than its validity, so the next step asks Zoho again. */
  const age = () => {
    details = { ...details, readAt: ago(180_000) }
  }
  const plan = () => {
    const ready = planOf(space, '3010')
    assert.ok(ready.state === 'ready')
    return ready.plan
  }
  return { space, zoho, age, plan, authorize, open: queue.open }
}

interface Script {
  /** Values that the lab answers, in order. Each check is read twice. */
  values?: string[]
  /** Checks asked for by the first judgement. It needs a limit above one. */
  more?: number[]
  /** Something that happens while the agent thinks. The call is counted from one. */
  thinking?: (call: number) => void
  /** Something that happens while the lab answers. */
  reading?: () => void
}

async function investigate(t: TestContext, bench: ReturnType<typeof panel>, script: Script = {}) {
  const { values = [], more, thinking, reading } = script
  const calls: AgentCall[] = []
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requests.push(url.pathname)
    reading?.()
    return Response.json({ value: values[requests.length - 1] ?? '90' })
  })
  const agent: Agent = async (call) => {
    calls.push(call)
    thinking?.(calls.length)
    const first = { id: 0, essential: true, reason: 'Efeito direto.' }
    const asked = calls.length === 2 ? more : undefined
    const judgement = {
      ...{ verdict: 'passed', basis: [0], explanation: 'Leitura comparada.', gaps: [] },
      readings: [{ id: 0, relation: 'decides' }],
      ...(asked ? { more: asked } : {}),
    }
    const answer =
      call.role === 'executor' ? { goal: 'A regra vale?', selected: [first], gaps: [] } : judgement
    const run = { model: 'synthetic', session: '', durationMs: 1, costUsd: 0.01 }
    return { answer, text: '', remark: '', ...run }
  }
  const plan = bench.plan()
  const { assistant } = plan.grant
  assert.ok(assistant)
  const inquiry = new Inquiry(bench.space, plan, assistant, agent)
  const observations = await inquiry.collect(new AbortController().signal)
  const record = inquiry.opinion(['Parecer: Aprovado', 'Motivo: leituras iguais.']).join('\n')
  return { inquiry, observations, record, calls, requests }
}

type Result = Awaited<ReturnType<typeof investigate>>
function assertInconclusive({ inquiry, record }: Result, reason: RegExp) {
  assert.equal(inquiry.settle('passed'), 'unknown')
  assert.equal(inquiry.settle('failed'), 'unknown')
  assert.match(record, /^Parecer: Inconclusivo\nMotivo: /)
  assert.match(record, reason)
}
test('revoking consent during the first GET prevents its repeat', async (t) => {
  const bench = panel(t)
  const result = await investigate(t, bench, {
    reading: () => {
      Object.assign(bench.space.options, { allowAssistant: false })
    },
  })
  assert.deepEqual(result.requests, ['/total'])
  assert.equal(result.calls.length, 1)
  assertInconclusive(result, /desligada/)
})

test('a partial comment is withheld even with unrelated words at both ends', (t) => {
  const ticket = panel(t).plan().ticket
  assert.equal(mustStayLocal(['Outro comentário sintético do teste'], ticket), true)
})

const repeated = /repete um texto ou código do Zoho/
const withheld = /Um valor lido no laboratório tem endereço/

test('a new comment that repeats an authorized text stops the first send', async (t) => {
  const bench = panel(t)
  bench.age()
  bench.zoho.comments = [comment(`O cliente escreveu: ${request}.`)]
  const result = await investigate(t, bench)
  assertInconclusive(result, repeated)
  assert.equal(bench.zoho.readings, 1)
  assert.deepEqual([result.calls.length, result.requests], [0, []])
})

test('a comment that changes while the agent thinks stops the lab and the next send', async (t) => {
  const bench = panel(t)
  const thinking = () => {
    bench.zoho.comments = [comment(request)]
    bench.age()
  }
  const result = await investigate(t, bench, { thinking })
  assertInconclusive(result, repeated)
  assert.deepEqual([result.calls.length, result.requests], [1, []])
})

test('a comment that changes while the lab answers stops the second send', async (t) => {
  const bench = panel(t)
  const reading = () => {
    bench.zoho.comments = [comment(request)]
    bench.age()
  }
  const result = await investigate(t, bench, { reading })
  assertInconclusive(result, repeated)
  assert.equal(result.calls.length, 1)
  assert.deepEqual(result.requests, ['/total'])
  assert.equal(result.observations[0]?.actual, '90')
})

test('a comment read by another page counts even while the reading is recent', async (t) => {
  const bench = panel(t)
  const thinking = () => {
    bench.zoho.comments = [comment(request)]
    void bench.open()
  }
  const result = await investigate(t, bench, { thinking })
  assertInconclusive(result, repeated)
  assert.deepEqual([result.calls.length, result.requests], [1, []])
})

test('an unrelated new comment and an ordinary value do not stop the investigation', async (t) => {
  const bench = panel(t)
  const thinking = (call: number) => {
    if (call > 1) return
    bench.zoho.comments = [comment('Outro comentário sem relação com os textos')]
    bench.age()
  }
  const result = await investigate(t, bench, { thinking })
  assert.equal(bench.zoho.readings, 1)
  assert.equal(result.calls.length, 2)
  assert.equal(result.inquiry.settle('passed'), 'passed')
  assert.match(result.record, /^Parecer: Aprovado/)
})

test('a lab value that must stay local is kept as proof and never sent', async (t) => {
  const cases: [string, string][] = [
    ['address', `${base}/total`],
    ['host with port', 'localhost:3000'],
    ['bare domain', 'loja.example.com'],
    ['route', '/admin/pedidos'],
    ['route after a sign', 'url=/admin'],
    ['encoded route', 'destino=%2Fadmin'],
    ['local file', 'C:\\qa\\cliente.txt'],
    ['e-mail', 'pessoa@example.com'],
    ['personal number', '529.982.247-25'],
    ['credential', 'token=sintetico123'],
    ['code of the ticket', 'Ver demo i301'],
    ['title of the ticket', 'COBRANCA ERRADA no fechamento mensal'],
    ['comment', 'Nota: primeiro comentário sintético do chamado.'],
    ['part of a subitem', 'sintético guardado apenas no subitem'],
  ]
  for (const [title, value] of cases) {
    for (const values of [
      [value, value],
      [value, '90'],
      ['90', value],
    ]) {
      await t.test(`${title}, read as ${JSON.stringify(values)}`, async (t) => {
        const result = await investigate(t, panel(t), { values })
        assertInconclusive(result, withheld)
        assert.equal(result.calls.length, 1)
        const [proof] = result.observations
        assert.deepEqual([proof?.actual, proof?.repeat], values)
        assert.match(proof?.steps.join('\n') ?? '', /GET http:\/\/127\.0\.0\.1:9\/total/)
        assert.equal(result.record.includes(value), false, 'the reason does not repeat the value')
      })
    }
  }
})

test('a value is compared with the comment that arrived after it was read', async (t) => {
  const bench = panel(t)
  const value = 'Situação aguardando nova conferência'
  const reading = () => {
    bench.zoho.comments = [comment(`Na tela aparece: ${value}`)]
    bench.age()
  }
  const result = await investigate(t, bench, { values: [value, value], reading })
  assertInconclusive(result, withheld)
  assert.equal(result.calls.length, 1)
  assert.equal(result.observations[0]?.actual, value)
})

test('a private value of a further reading stops the third call', async (t) => {
  const bench = panel(t)
  bench.authorize(request, 2)
  const values = ['90', '90', '/admin', '/admin']
  const result = await investigate(t, bench, { values, more: [1] })
  assertInconclusive(result, withheld)
  assert.equal(result.calls.length, 2)
  assert.deepEqual(result.requests, ['/total', '/total', '/fee', '/fee'])
  assert.equal(result.observations.length, 2)
})

test('an ordinary divergence is still sent for judgement', async (t) => {
  const result = await investigate(t, panel(t), { values: ['100', '100'] })
  assert.equal(result.calls.length, 2)
  assert.match(result.calls[1]?.context ?? '', /"actual":"100"/)
})

test('the consent refuses the same addresses in the texts of the operator', (t) => {
  const { space, plan, authorize } = panel(t)
  assert.equal(consentOf(space, plan()).state, 'ready')
  for (const text of ['Abrir localhost:3000', 'Abrir loja.example.com', 'Usar rota=/admin']) {
    authorize(text)
    assert.equal(consentOf(space, plan()).state, 'blocked', text)
  }
  for (const text of ['Somar taxa e/ou desconto', 'Vence em 10/12/2026', 'Total de 1.234,50']) {
    authorize(text)
    assert.equal(consentOf(space, plan()).state, 'ready', text)
  }
})
