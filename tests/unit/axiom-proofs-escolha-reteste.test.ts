import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import type { MarketOptions } from '../../src/modules/axiom/market.js'
import { idIn, marketFolder, openMarket } from '../support/axiom-market.js'
import { scriptedAgent } from '../support/scripted-agent.js'

type Market = Awaited<ReturnType<typeof openMarket>>
type Advisor = NonNullable<MarketOptions['advisor']>

/** Below the limit of one call, so the first budget shows which limit is in force. */
const limits = (usd: number) => ({ light: usd, moderate: usd, high: usd, maximum: usd })

/** Opens one panel at a time over the same folder and closes the last one before removing it. */
function panels(context: TestContext) {
  let current: Market | undefined
  const close = async () => {
    const market = current
    current = undefined
    await market?.close()
  }
  context.after(close)
  const folder = marketFolder(context)
  return async (extra: Partial<MarketOptions> = {}) => {
    await close()
    current = await openMarket(folder, { allowAssistant: true, ...extra })
    return current
  }
}

/** Scripted provider that records each call. No real client is ever called. */
function provider(usd: number) {
  const scripted = scriptedAgent()
  scripted.release()
  const calls: AgentCall[] = []
  const agents: NonNullable<MarketOptions['agents']> = {
    limitUsd: limits(usd),
    ask: (call, signal) => {
      calls.push(call)
      return scripted.agents.ask(call, signal)
    },
  }
  return { agents, calls }
}

/** Investigate, report the failure and install the version that says it fixes it. */
async function corrected(market: Market, fields: Record<string, string>) {
  const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
  const start = { op: 'mission-start', id: ticket, effort: 'light', expected: '1' }
  const id = idIn(await market.go({ ...start, ...fields }))
  await market.desk.idle()
  const report = market.desk.publication(id, 'report')
  assert.ok(report)
  const { digest } = report
  const preview = await market.get(`?view=mission-report&id=${id}`)
  assert.match(preview, /Publicação só na simulação/)
  assert.doesNotMatch(preview, /Nenhum acesso externo/)
  await market.go({ op: 'mission-approve', id: report.id, digest })
  await market.go({ op: 'mission-install', id })
  return id
}

const page = (market: Market, id: string) => market.get(`?view=mission-report&id=${id}`)
const button = />Retestar correção</

/** The person must read the words before reaching the button. */
function before(html: string, ...words: RegExp[]) {
  const text = html.slice(0, html.search(button))
  assert.match(html, button)
  for (const word of words) assert.match(text, word)
}

test('the retest of real agents announces the limit that the engine applies', async (context) => {
  const open = panels(context)
  const id = await corrected(await open({ agents: provider(0.9).agents }), { mode: 'agents' })

  const { agents, calls } = provider(0.6)
  const market = await open({ agents })
  const html = await page(market, id)
  before(
    html,
    /Leve · Executor Claude 1 \(Sonnet/,
    /Até US\$ 0,60\. É um teto novo/,
    /O reteste usa IA real: Claude\./,
    /observações do laboratório vão para o provedor e consomem cota/,
    /Publicação só na simulação/,
  )
  assert.doesNotMatch(html, /US\$ 0,90|sem teto|Nenhum acesso externo/)
  assert.equal(calls.length, 0, 'reading the page calls nobody')

  const retest = idIn(await market.go({ op: 'mission-retest', id, expected: '2' }))
  await market.desk.idle()
  assert.equal(calls[0]?.budgetUsd, 0.6)
  const after = await page(market, id)
  assert.match(after, />Ver reteste</)
  assert.doesNotMatch(after, /O reteste usa IA real|US\$/)
  assert.match(await market.get(`?view=mission&id=${retest}`), /Zoho simulado · Claude · Leve/)
})

test('a retest of real agents is not offered without the permission for them', async (context) => {
  const open = panels(context)
  const id = await corrected(await open({ agents: provider(0.9).agents }), { mode: 'agents' })
  for (const allowAssistant of [true, false]) {
    const market = await open({ allowAssistant })
    const html = await page(market, id)
    assert.match(html, /AXIOM_AGENTS=1 e AXIOM_REAL_MISSIONS=1/)
    assert.match(html, /repete a equipe original, que usa IA real/)
    assert.doesNotMatch(html, /value="mission-retest"|US\$/)
    const answer = await market.post({ op: 'mission-retest', id, expected: '2' })
    assert.match(answer.headers.get('location') ?? '', /notice=/)
    assert.equal(market.desk.attempts().length, 1)
  }
})

test('the retest of a simulation with real advisors never promises a limit', async (context) => {
  const consulted: string[] = []
  const advisor: Advisor = async (client) => {
    consulted.push(client)
    return 'Sugestão do dublê.'
  }
  const open = panels(context)
  const first = await open({ advisor, agents: provider(0.9).agents })
  const id = await corrected(first, { executor: 'codex' })
  assert.match(
    await first.get(`?view=mission&id=${id}`),
    /Zoho simulado · Simulação com sugestões de Codex · Leve/,
  )
  const html = await page(first, id)
  before(
    html,
    /Leve · Executor Codex 1 \(modelo padrão do cliente\)/,
    /Desconhecido e sem teto/,
    /O reteste usa IA real: Simulação com sugestões de Codex\./,
    /títulos dos cenários vão para o provedor e podem consumir cota/,
  )
  assert.doesNotMatch(html, /US\$|teto novo/)

  const blocked = await open({ advisor, allowAssistant: false })
  const closed = await page(blocked, id)
  assert.match(closed, /abra o painel com AXIOM_AGENTS=1\./)
  assert.doesNotMatch(closed, /value="mission-retest"|AXIOM_REAL_MISSIONS/)

  assert.deepEqual(consulted, ['codex'])
  const market = await open({ advisor })
  await market.go({ op: 'mission-retest', id, expected: '2' })
  await market.desk.idle()
  assert.deepEqual(consulted, ['codex', 'codex'])
})

test('the retest without AI says so and needs no permission', async (context) => {
  const advisor: Advisor = () => Promise.reject(new Error('No client may be called'))
  const market = await panels(context)({ advisor, allowAssistant: false })
  const id = await corrected(market, {})
  assert.match(
    await market.get(`?view=mission&id=${id}`),
    /Zoho simulado · Simulação sem IA · Leve/,
  )
  const html = await page(market, id)
  before(html, /Leve · Executor simulado 1 \(sem IA\)/, /Nada vai para um provedor/)
  assert.doesNotMatch(html, /IA real|cota|US\$/)
  await market.go({ op: 'mission-retest', id, expected: '2' })
  await market.desk.idle()
  assert.equal(market.desk.attempts()[0]?.outcome, 'passed')
})
