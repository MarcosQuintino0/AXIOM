import assert from 'node:assert/strict'
import { test } from 'node:test'

import { startPanel } from '../../src/cli/axiom.js'
import type { AttemptView } from '../../src/modules/axiom/missions/model.js'
import { idIn, marketFolder, openMarket } from '../support/axiom-market.js'
import { until } from '../support/missions.js'

type Market = Awaited<ReturnType<typeof openMarket>>

const light = { effort: 'light', expected: '1' }

/** Receive ticket 4521, investigate it to the end and return the recorded attempt. */
async function investigate(market: Market, fields: Record<string, string> = {}) {
  const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
  const id = idIn(await market.go({ op: 'mission-start', id: ticket, ...light, ...fields }))
  await market.desk.idle()
  return { ticket, attempt: read(market, id) }
}
function read({ desk }: Market, id: string) {
  const attempt = desk.attempt(id)
  assert.ok(attempt)
  return attempt
}
const caseOf = (attempt: AttemptView, id: string) => {
  const found = attempt.cases.find((item) => item.spec.id === id)
  assert.ok(found, id)
  return found
}
/** Approve the text on screen, exactly as the page would. */
async function approve(
  market: Market,
  attempt: string,
  kind: 'report',
  extra: Record<string, string> = {},
) {
  const draft = market.desk.publication(attempt, kind)
  assert.ok(draft, kind)
  await market.go({ op: 'mission-approve', id: draft.id, digest: draft.digest, ...extra })
  return draft
}

test('one click goes from the ticket to a failure proved by the laboratory records', async (context) => {
  const market = await openMarket(marketFolder(context))
  try {
    const { attempt } = await investigate(market)
    assert.equal(attempt.status, 'ended')
    assert.equal(attempt.outcome, 'failed')
    assert.equal(attempt.review, 'none')
    assert.deepEqual(
      attempt.plans.map((plan) => plan.cases.length),
      [5, 6],
    )
    assert.deepEqual(attempt.counts, { passed: 4, failed: 1, unknown: 1, total: 6 })
    const race = caseOf(attempt, 'CT-06')
    assert.equal(race.results.length, 2)
    const subjects = race.results.map((result) => result.evidence.subject)
    assert.equal(new Set(subjects).size, 2, 'the reproduction uses a restored sale')
    for (const { evidence } of race.results) {
      assert.match(evidence.expected, /^1 /)
      assert.match(evidence.observed, /^2 /)
      assert.match(evidence.caution ?? '', /único crédito/)
    }
    assert.equal(caseOf(attempt, 'CT-05').status, 'unknown')
    const verdict = await market.get('?view=mission-verdict&id=' + attempt.id)
    assert.match(verdict, /<h2>.*A venda gerou 2 solicitações de estorno\. O esperado era 1\./)
    assert.doesNotMatch(verdict, /Defeito do produto/, 'the page tells what happened')
    assert.match(verdict, /Não há prova de crédito em dobro/)
  } finally {
    await market.close()
  }
})

test('the full cycle ends in the proof of the correction, without a release note', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { desk, go, get } = market
  try {
    const { attempt } = await investigate(market)
    assert.equal(desk.publication(attempt.id, 'note'), undefined)
    assert.match(
      (await market.post({ op: 'mission-retest', id: attempt.id, expected: '2' })).headers.get(
        'location',
      ) ?? '',
      /notice=/,
      'a retest needs the report and another version',
    )
    await approve(market, attempt.id, 'report')
    const report = desk.publication(attempt.id, 'report')
    assert.equal(report?.state, 'confirmed')
    assert.match(report?.receipt ?? '', /^Z-/)
    await go({ op: 'mission-install', id: attempt.id })
    assert.equal(desk.installation('A').version, '4.18.3')
    const second = idIn(await go({ op: 'mission-retest', id: attempt.id, expected: '2' }))
    await desk.idle()
    const retest = read(market, second)
    assert.equal(retest.kind, 'retest')
    assert.equal(retest.outcome, 'passed')
    assert.equal(caseOf(retest, 'CT-06').results.length, 2)
    assert.match(await get('?view=mission-retest&id=' + second), /4\.18\.2[\s\S]*4\.18\.3/)
    assert.equal(desk.publication(second, 'note'), undefined)
    assert.equal(market.space.notes.list().length, 0, 'only a person asks for a release note')
    assert.doesNotMatch(await get('?view=missions'), /Revisar RN|RN para aprovar/)
    assert.equal(read(market, attempt.id).outcome, 'failed', 'the first result is kept')
  } finally {
    await market.close()
  }
})

test('an inconclusive retest can be repeated on the same installation after clarifying the deadline', async (context) => {
  const market = await openMarket(marketFolder(context), { delay: 12 })
  const { desk, go, get } = market
  const answer = async (id: string) => {
    await until(() => read(market, id).questionOpen)
    desk.answer(id, 'decide')
    await desk.idle()
  }
  try {
    const ticket = idIn(await go({ op: 'mission-receive', id: 'one' }))
    const id = idIn(await go({ op: 'mission-start', id: ticket, ...light }))
    await answer(id)
    assert.equal(caseOf(read(market, id), 'CT-05').status, 'passed')
    await approve(market, id, 'report')
    await go({ op: 'mission-install', id })
    const second = idIn(await go({ op: 'mission-retest', id, expected: '2' }))
    await desk.idle()
    assert.equal(read(market, second).outcome, 'unknown')
    assert.equal(desk.publication(second, 'note'), undefined)
    assert.doesNotMatch(await get('?view=mission-retest&id=' + second), /Correção verificada/)
    assert.match(await get('?view=mission-report&id=' + id), /Retestar correção/)
    assert.equal(desk.retest(id, 2), second)
    const next = idIn(await go({ op: 'mission-retest', id, expected: '3' }))
    assert.notEqual(next, second)
    await answer(next)
    assert.equal(read(market, next).outcome, 'passed')
    assert.match(await get('?view=mission-retest&id=' + next), /Correção verificada/)
  } finally {
    await market.close()
  }
})

test('ten tickets give passed, failed and inconclusive results from executed scenarios', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { desk, go } = market
  try {
    await go({ op: 'mission-receive', id: 'batch' })
    assert.equal(desk.tickets().length, 10)
    await go({ op: 'mission-start-all', id: '', effort: 'light' })
    await go({ op: 'mission-start-all', id: '', effort: 'light' })
    assert.equal(desk.attempts().length, 10, 'a second click starts nothing')
    await desk.idle()
    const outcomes = Object.fromEntries(
      desk.attempts().map((item) => [item.ticketNumber, item.outcome]),
    )
    assert.deepEqual(outcomes, {
      4521: 'failed',
      4522: 'passed',
      4523: 'passed',
      4524: 'passed',
      4525: 'passed',
      4526: 'unknown',
      4527: 'failed',
      4528: 'passed',
      4529: 'passed',
      4530: 'passed',
    })
    const lost = desk.attempts().find((item) => item.ticketNumber === '4523')
    const events = read(market, lost?.id ?? '').events.map((event) => event.text)
    assert.ok(events.some((text) => text.includes('Não será reenviada')))
  } finally {
    await market.close()
  }
})

test('a correction that does not fix the defect never reaches a release note', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { desk, go } = market
  try {
    await go({ op: 'mission-receive', id: 'batch' })
    const ticket = desk.ticket('4527')
    assert.ok(ticket)
    const id = idIn(await go({ op: 'mission-start', id: ticket.id, ...light }))
    await desk.idle()
    await approve(market, id, 'report')
    await go({ op: 'mission-install', id })
    const second = idIn(await go({ op: 'mission-retest', id, expected: '2' }))
    await desk.idle()
    assert.equal(read(market, second).outcome, 'failed')
    assert.equal(desk.publication(second, 'note'), undefined)
    const page = await market.get('?view=mission-note&id=' + second)
    assert.match(page, /<h1>Release Note: /, 'an older address opens the ticket')
    assert.doesNotMatch(page, /4\.18\.3|mission-approve/)
  } finally {
    await market.close()
  }
})

test('the work goes on without a page and survives closing the panel', async (context) => {
  const folder = marketFolder(context)
  const first = await openMarket(folder, { delay: 15 })
  const ticket = idIn(await first.go({ op: 'mission-receive', id: 'one' }))
  const id = idIn(await first.go({ op: 'mission-start', id: ticket, ...light }))
  await first.close()
  const second = await openMarket(folder)
  try {
    await second.desk.idle()
    const attempt = read(second, id)
    assert.equal(attempt.outcome, 'failed')
    assert.deepEqual(attempt.counts, { passed: 4, failed: 1, unknown: 1, total: 6 })
    assert.equal(caseOf(attempt, 'CT-01').results.length, 1, 'finished scenarios do not run again')
    assert.equal(second.desk.attempts().length, 1)
  } finally {
    await second.close()
  }
})

test('double start and double approval create one attempt and one receipt', async (context) => {
  const market = await openMarket(marketFolder(context))
  try {
    const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
    const start = { op: 'mission-start', id: ticket, ...light }
    const [one, two] = await Promise.all([market.go(start), market.go(start)])
    assert.equal(idIn(one), idIn(two))
    await market.desk.idle()
    const draft = market.desk.publication(idIn(one), 'report')
    assert.ok(draft)
    const approval = { op: 'mission-approve', id: draft.id, digest: draft.digest }
    await Promise.all([market.go(approval), market.go(approval)])
    const receipt = market.desk.publication(idIn(one), 'report')?.receipt
    await market.go(approval)
    assert.ok(receipt)
    assert.equal(market.desk.publication(idIn(one), 'report')?.receipt, receipt)
  } finally {
    await market.close()
  }
})

test('a lost receipt is checked at the destination before anything is sent again', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { desk, go, get, post } = market
  try {
    const { attempt } = await investigate(market)
    const draft = await approve(market, attempt.id, 'report', { lose: '1' })
    assert.equal(desk.publication(attempt.id, 'report')?.state, 'uncertain')
    assert.doesNotMatch(
      await get('?view=mission-report&id=' + attempt.id),
      /value="mission-approve"/,
    )
    const again = await post({ op: 'mission-approve', id: draft.id, digest: draft.digest })
    assert.match(again.headers.get('location') ?? '', /notice=/)
    await go({ op: 'mission-check', id: draft.id })
    assert.equal(desk.publication(attempt.id, 'report')?.state, 'confirmed')
  } finally {
    await market.close()
  }
})

test('a changed text needs a new approval', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { desk, go, post } = market
  try {
    const { attempt } = await investigate(market)
    const draft = desk.publication(attempt.id, 'report')
    assert.ok(draft)
    await go({ op: 'mission-edit', id: draft.id, text: 'Texto revisado <b>' })
    const old = await post({ op: 'mission-approve', id: draft.id, digest: draft.digest })
    assert.match(old.headers.get('location') ?? '', /notice=/)
    assert.equal(desk.publication(attempt.id, 'report')?.state, 'draft')
    assert.match(
      await market.get('?view=mission-report&id=' + attempt.id),
      /Texto revisado &lt;b&gt;/,
    )
    await approve(market, attempt.id, 'report')
  } finally {
    await market.close()
  }
})

test('every write needs the token, the origin and a known operation', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { post, desk } = market
  try {
    const receive = { op: 'mission-receive', id: 'one' }
    assert.equal((await post({ ...receive, csrf: 'wrong' })).status, 403)
    assert.equal((await post(receive, { origin: 'https://invalid.example' })).status, 403)
    for (const op of ['mission-shell', 'arrive', 'start', 'repo-connect', 'guard', '__proto__'])
      assert.equal((await post({ op, id: 'one' })).status, 409, op)
    assert.equal(desk.tickets().length, 0)
    const ticket = idIn(await market.go(receive))
    for (const fields of [
      { effort: 'all', expected: '1' },
      { effort: 'light', expected: 'x' },
      { effort: 'light', expected: '1', executor: 'bash' },
      { effort: 'light', expected: '1', executor: 'claude' },
    ]) {
      const answer = await post({ op: 'mission-start', id: ticket, ...fields })
      assert.match(answer.headers.get('location') ?? '', /notice=/, JSON.stringify(fields))
    }
    assert.equal(desk.attempts().length, 0)
  } finally {
    await market.close()
  }
})

test('the simulation and the products of the person never meet', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { root, url, post } = market
  try {
    const answer = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: new URL(url).origin },
      body: new URLSearchParams({
        csrf: /name="csrf" value="([^"]+)"/.exec(await (await fetch(url)).text())?.[1] ?? '',
        op: 'mission-receive',
        id: 'one',
      }),
    })
    assert.equal(answer.status, 409, 'the clinic has no missions')
    const clinic = await (await fetch(url)).text()
    assert.match(clinic, /href="\/p\/mercado-demo\/\?view=missions"[^>]*>.*Investigações/)
    await post({ op: 'product-add', name: 'Loja', base: '' })
    const product = await (await fetch(url + 'p/loja/')).text()
    assert.match(product, /<a href="\?view=investigate">[^>]*>?[\s\S]*?Investigações</)
    assert.doesNotMatch(product, /mercado-demo\/\?view=missions/)
    const taken = await post({ op: 'product-add', name: 'Mercado Demo', base: '' })
    assert.match(taken.headers.get('location') ?? '', /notice=/)
    await market.go({ op: 'mission-receive', id: 'one' })
    assert.doesNotMatch(await (await fetch(url + '?view=activities')).text(), /4521/)
    assert.doesNotMatch(await market.get('?view=activities'), /1842/)
    assert.equal(root.snapshot.tickets.length, 5)
  } finally {
    await market.close()
  }
})

test('a real client only advises, and its failure is visible', async (context) => {
  const seen: string[] = []
  const market = await openMarket(marketFolder(context), {
    allowAssistant: true,
    advisor: (client, text) => {
      seen.push(client + ' ' + text)
      if (client === 'codex') return Promise.reject(new Error('O agente excedeu o tempo limite.'))
      return Promise.resolve('Parecer: Aprovado <script>alert(1)</script>')
    },
  })
  try {
    const { attempt } = await investigate(market, {
      effort: 'moderate',
      executor: 'claude',
      reviewer: 'codex',
    })
    assert.equal(attempt.outcome, 'failed', 'the text of the client changes nothing')
    assert.equal(attempt.review, 'pending')
    assert.deepEqual(
      attempt.advice.map((item) => [item.role.client, item.state]),
      [
        ['claude', 'received'],
        ['codex', 'failed'],
      ],
    )
    assert.equal(seen.length, 2)
    assert.doesNotMatch(seen[1] ?? '', /2 solicita|Reprovado/, 'the reviewer sees no conclusion')
    for (const tab of ['run', 'plan', 'log']) {
      const page = await market.get(`?view=mission&id=${attempt.id}&tab=${tab}`)
      assert.doesNotMatch(page, /<script>alert/)
    }
    assert.match(
      await market.get('?view=mission&id=' + attempt.id),
      /O agente excedeu o tempo limite/,
    )
  } finally {
    await market.close()
  }
})

test('a second panel opens without the simulation that the first one is using', async (context) => {
  const folder = marketFolder(context)
  const market = await openMarket(folder)
  const said = context.mock.method(console, 'error', () => {})
  try {
    const second = await startPanel({ AXIOM_HOME: folder })
    try {
      assert.equal((await fetch(second.url)).status, 200)
      assert.equal((await fetch(second.url + 'p/mercado-demo/')).status, 404)
      assert.match(String(said.mock.calls[0]?.arguments[0]), /outro painel já usa esta pasta/)
    } finally {
      await second.close()
    }
    await market.go({ op: 'mission-receive', id: 'one' })
  } finally {
    await market.close()
  }
})

test('every screen opens in every situation and keeps one main title', async (context) => {
  const market = await openMarket(marketFolder(context))
  const { get, go } = market
  const single = async (query: string) => {
    const html = await get(query)
    // The title is in the content or, when the section is the page, in the top bar.
    assert.equal(html.match(/<h1[ >]/g)?.length, 1, query)
  }
  const views = ['home', 'activities', 'missions', 'reports', 'knowledge', 'rule', 'suites']
  views.push('runs', 'products', 'repos', 'connections', 'simulate', 'flow', 'unknown')
  views.push('release-notes')
  const inner = ['ticket', 'mission-team', 'mission', 'mission-guide', 'mission-question']
  inner.push('mission-raise', 'mission-verdict', 'mission-report', 'mission-retest', 'mission-note')
  try {
    for (const view of [...views, ...inner]) await single('?view=' + view)
    await go({ op: 'mission-receive', id: 'batch' })
    for (const view of views) await single('?view=' + view)
    const { ticket, attempt } = await investigate(market)
    for (const view of views) await single('?view=' + view)
    for (const view of inner)
      for (const id of [ticket, attempt.id, '%22%3E%3Cimg%3E'])
        await single(`?view=${view}&id=${id}`)
    for (const tab of ['run', 'impact', 'plan', 'evidence', 'log', 'unknown'])
      await single(`?view=mission&id=${attempt.id}&tab=${tab}`)
  } finally {
    await market.close()
  }
})
