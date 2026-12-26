import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import type { MarketOptions } from '../../src/modules/axiom/market.js'
import { type AgentClient, Refusal } from '../../src/modules/axiom/missions/model.js'
import { idIn, marketFolder, openMarket } from '../support/axiom-market.js'
import { scriptedAgent } from '../support/scripted-agent.js'

/** Below the limit of one call, so the budget of each call shows which limit is in force. */
const limitUsd = { light: 0.5, moderate: 0.9, high: 0.9, maximum: 0.9 }

type Market = Awaited<ReturnType<typeof openMarket>>

/** Hooks run in order, so the panels must be closed by one registered before the folder. */
function panels(context: TestContext) {
  const open = new Set<Market>()
  context.after(async () => {
    for (const market of open) await market.close()
  })
  const folder = marketFolder(context)
  return {
    async open(extra: Partial<MarketOptions> = {}) {
      const market = await openMarket(folder, { allowAssistant: true, ...extra })
      open.add(market)
      return market
    },
    async close(market: Market) {
      open.delete(market)
      await market.close()
    },
  }
}
const opened = (context: TestContext, extra: Partial<MarketOptions>) => panels(context).open(extra)

/** Finish a light investigation and return its address. */
async function finished(market: Market, fields: Record<string, string>) {
  const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
  const start = { op: 'mission-start', id: ticket, effort: 'light', expected: '1' }
  const id = idIn(await market.go({ ...start, ...fields }))
  await market.desk.idle()
  assert.equal(market.desk.attempt(id)?.status, 'ended')
  return { ticket, id }
}

/** A finished real investigation whose provider is scripted. No client is ever called. */
async function real(context: TestContext) {
  const scripted = scriptedAgent()
  scripted.release()
  const calls: AgentCall[] = []
  const agents: NonNullable<MarketOptions['agents']> = {
    limitUsd,
    ask: (call, signal) => {
      calls.push(call)
      return scripted.agents.ask(call, signal)
    },
  }
  const market = await opened(context, { agents })
  const { id } = await finished(market, { mode: 'agents' })
  assert.ok(calls.length > 0)
  return { market, id, calls }
}

test('a real investigation refuses any reviewer but Claude before it changes', async (context) => {
  const { market, id, calls } = await real(context)
  market.desk.read(id)
  const before = market.desk.attempt(id)
  const report = market.desk.publication(id, 'report')
  assert.ok(before?.readAt)
  assert.ok(report)
  const asked = calls.length

  for (const client of ['simulated', 'codex'] satisfies AgentClient[])
    assert.throws(
      () => market.desk.raise(id, client),
      (error) => error instanceof Refusal && /precisa ser o Claude/.test(error.message),
    )
  // An old page or a form without the field is not an authorization either.
  for (const reviewer of [{}, { reviewer: 'simulated' }, { reviewer: 'codex' }]) {
    const answer = await market.post({ op: 'mission-raise', id, ...reviewer })
    assert.match(answer.headers.get('location') ?? '', /notice=/)
  }
  await market.desk.idle()

  assert.deepEqual(market.desk.attempt(id), before)
  assert.deepEqual(market.desk.publication(id, 'report'), report)
  assert.equal(calls.length, asked)
})

test('the page fixes Claude and the engine applies the limit that it announced', async (context) => {
  const { market, id, calls } = await real(context)
  const html = await market.get(`?view=mission-raise&id=${id}`)
  assert.match(html, /investigação inteira pode custar até US\$ 0,90\./)
  assert.match(html, /Claude, Sonnet/)
  assert.match(html, /chama o Claude real.*consome cota/)
  assert.match(html, /type="hidden" name="reviewer" value="claude"/)
  assert.match(html, />Autorizar revisão com o Claude</)
  assert.doesNotMatch(html, /<select|Codex|Simulado, sem IA/)

  const asked = calls.length
  const spent = market.desk.attempt(id)?.spentUsd ?? 0
  await market.go({ op: 'mission-raise', id, reviewer: 'claude' })
  await market.desk.idle()

  const added = calls.slice(asked)
  assert.ok(added.length > 0)
  assert.ok(added.every((call) => call.role === 'reviewer'))
  const budget = added[0]?.budgetUsd ?? 0
  assert.ok(budget > limitUsd.light && budget <= limitUsd.moderate - spent, String(budget))
  assert.equal(market.desk.attempt(id)?.review, 'confirmed')
})

test('a panel opened again announces the limit that is in force now', async (context) => {
  const panel = panels(context)
  const scripted = scriptedAgent()
  scripted.release()
  const first = await panel.open({ agents: { ...scripted.agents, limitUsd } })
  const { id } = await finished(first, { mode: 'agents' })
  await panel.close(first)

  const changed = { light: 0.7, moderate: 0.7, high: 0.7, maximum: 0.7 }
  const market = await panel.open({ agents: { ...scripted.agents, limitUsd: changed } })
  const html = await market.get(`?view=mission-raise&id=${id}`)
  assert.match(html, /pode custar até US\$ 0,70\./)
  assert.doesNotMatch(html, /US\$ 0,[59]0/)
})

test('a real investigation offers no review when the panel lost its permission', async (context) => {
  const panel = panels(context)
  const scripted = scriptedAgent()
  scripted.release()
  const first = await panel.open({ agents: scripted.agents })
  const { id } = await finished(first, { mode: 'agents' })
  await panel.close(first)

  const market = await panel.open()
  const html = await market.get(`?view=mission-raise&id=${id}`)
  assert.match(html, /AXIOM_REAL_MISSIONS=1/)
  assert.doesNotMatch(html, /value="mission-raise"/)
  assert.throws(() => market.desk.raise(id, 'claude'), /não estão habilitadas/)
})

test('a simulation advised by a real client is never called free of AI', async (context) => {
  const consulted: string[] = []
  const advisor: NonNullable<MarketOptions['advisor']> = async (client) => {
    consulted.push(client)
    return 'Sugestão do dublê.'
  }
  const market = await opened(context, { advisor })
  const { ticket, id } = await finished(market, { executor: 'codex' })
  assert.deepEqual(consulted, ['codex'])

  const list = await market.get(`?view=ticket&id=${ticket}`)
  assert.match(list, /4\.18\.2 · Simulação com sugestões de Codex/)
  assert.doesNotMatch(list, /4\.18\.2 · Simulação sem IA/)
  const agents = await market.get(`?view=mission&id=${id}&tab=run`)
  assert.match(agents, /Simulação com sugestões de Codex\. As sugestões não mudam o resultado\./)
  assert.match(agents, /pode consumir cota, com custo desconhecido/)

  await market.go({ op: 'mission-raise', id, reviewer: 'claude' })
  await market.desk.idle()
  assert.deepEqual(consulted, ['codex', 'claude'])
  const both = await market.get(`?view=ticket&id=${ticket}`)
  assert.match(both, /Simulação com sugestões de Codex e Claude/)
})

test('a simulation without AI keeps its name, its choice and no cost', async (context) => {
  const advisor: NonNullable<MarketOptions['advisor']> = () =>
    Promise.reject(new Error('No client may be called'))
  const market = await opened(context, { advisor })
  const { ticket, id } = await finished(market, {})
  assert.match(await market.get(`?view=ticket&id=${ticket}`), /4\.18\.2 · Simulação sem IA/)
  const run = await market.get(`?view=mission&id=${id}&tab=run`)
  assert.match(run, /Simulação sem IA\. As sugestões não mudam o resultado\./)
  assert.doesNotMatch(run, /consumir cota/)
  const raise = await market.get(`?view=mission-raise&id=${id}`)
  assert.match(raise, /value="simulated" selected/)
  assert.match(raise, /não há teto/)
  assert.doesNotMatch(raise, /US\$/)

  await market.go({ op: 'mission-raise', id, reviewer: 'simulated' })
  await market.desk.idle()
  assert.equal(market.desk.attempt(id)?.review, 'confirmed')
})

test('the team page does not hide real advisors behind a promise of no AI', async (context) => {
  const scripted = scriptedAgent()
  const market = await opened(context, { agents: { ...scripted.agents, limitUsd } })
  const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
  const team = await market.get(`?view=mission-team&id=${ticket}`)
  assert.match(team, /Usar a simulação</)
  assert.match(team, /limite de US\$ 0,90 com o Claude/)
  assert.match(team, /não há teto e o agente só sugere/)
})
