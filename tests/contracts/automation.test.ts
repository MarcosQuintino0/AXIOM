import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))

function testEnvironment(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-automation-'))
  const root = join(base, 'input')
  mkdirSync(root)
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  const cli = (...args: string[]): unknown =>
    JSON.parse(
      execFileSync(process.execPath, [entry, '--root', root, 'automation', ...args], {
        cwd: root,
        encoding: 'utf8',
      }),
    )
  return { base, root, cli }
}

test('the CLI distinguishes a response from a declared readback and rejects null', (t) => {
  const { root, cli } = testEnvironment(t)
  const facts = {
    id: 'LINE-01',
    product: 'invoices',
    criterion: 'lines',
    revision: '1',
    layer: 'backend',
    subject: 'count',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'contract',
        ref: 'contracts/invoices',
        revision: '1',
        status: 'approved',
        reviewer: 'owner',
        expected: 1,
      },
    ],
  }
  function save(readback?: unknown) {
    writeFileSync(join(root, 'facts.json'), JSON.stringify({ ...facts, readback }))
  }

  save()
  const response = cli('decide', 'facts.json')
  assert.ok(response && typeof response === 'object' && !('readback' in response))
  assert.ok('decision' in response && response.decision === 'automate')
  const readback = { resource: '/invoices/line-01', initial: 0 }
  save(readback)
  assert.deepEqual(cli('decide', 'facts.json'), { ...response, readback })

  save(null)
  const rejected = spawnSync(
    process.execPath,
    [entry, '--root', root, 'automation', 'decide', 'facts.json'],
    { cwd: root, encoding: 'utf8' },
  )
  assert.equal(rejected.status, 1)
  assert.equal(rejected.stdout, '')
  assert.match(rejected.stderr, /readback cannot be null.*resource and initial.*omit readback/u)
})

test('the installed CLI keeps a contradictory observation out of an isolated API project', (t) => {
  const { base, root, cli } = testEnvironment(t)
  const workspace = join(base, 'workspace')
  const project = join(workspace, 'returns-api')
  cli('project', 'init', workspace)
  cli('project', 'create', workspace, 'api', 'returns-api', 'returns')
  const rule = {
    kind: 'decision',
    ref: 'rules/returns',
    revision: '4',
    status: 'approved',
    reviewer: 'owner',
    expected: 57,
  }
  const facts = {
    id: 'BAL-04',
    product: 'returns',
    layer: 'backend',
    criterion: 'balance',
    revision: '4',
    subject: 'balance',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [rule],
  }
  const save = (value: unknown) => writeFileSync(join(root, 'facts.json'), JSON.stringify(value))
  const generate = () =>
    cli('project', 'generate', workspace, 'returns-api', 'facts.json', 'script.json')
  const list = () => readdirSync(project, { recursive: true }).sort()
  const before = list()
  save({ ...facts, observed: 45 })
  assert.match(JSON.stringify(cli('decide', 'facts.json')), /"decision":"investigate"/)
  assert.match(JSON.stringify(generate()), /"decision":"investigate"/)
  assert.deepEqual(list(), before)
  save({ ...facts, observed: 57 })
  writeFileSync(
    join(root, 'script.json'),
    JSON.stringify({
      domain: 'returns',
      behavior: 'balance',
      suite: 'Balance after cancellation',
      title: 'Restores the full credit balance after cancellation',
      scope: 'Preloaded cancellation for the current account',
      limit: 'Reads balance after cancellation only',
      request: { method: 'GET', path: '/account', status: 200 },
    }),
  )
  assert.match(JSON.stringify(generate()), /"decision":"automate"/)
  const spec = list().find((name) => name.toString().endsWith('.spec.ts'))
  assert.ok(spec)
  const text = readFileSync(join(project, spec.toString()), 'utf8')
  assert.match(text, /57/)
  assert.match(text, /BAL-04/)
  assert.ok(!existsSync(join(root, '.qa')))
})

function followUpSection(heading: string) {
  const guide = readFileSync(new URL('../../docs/automacao.md', import.meta.url), 'utf8')
  const section = guide.split('### ' + heading)[1]?.split(/\n##+ /u)[0]
  assert.ok(section)
  return section
}

test('the documented two-part request retains answered categories and suspends a draft', (t) => {
  const { root, cli } = testEnvironment(t)
  const section = followUpSection('Conferir o que falta responder')
  const blocks = Array.from(section.matchAll(/```json\s*([^\x60]+)```/gu))
  assert.equal(blocks.length, 1)
  const request = {
    id: 'WARRANTY-1',
    product: 'repairs',
    criterion: 'free-part',
    layer: 'backend',
    subject: 'covered',
    revision: '1',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [],
    ...JSON.parse(blocks[0]?.[1] ?? ''),
  }
  function decide(name: string, value: unknown) {
    writeFileSync(join(root, name), JSON.stringify(value), { flag: 'wx' })
    return cli('decide', name)
  }
  const { requestToken } = progress(decide('request.json', request))
  const reply = {
    requestToken,
    ref: 'records/purchase',
    reviewer: 'Business owner',
    revision: '1',
    status: 'approved',
    answers: { input: '2026-01-01' },
  }
  const answered = decide('date.json', { ...request, followUp: { ...request.followUp, reply } })
  assert.partialDeepStrictEqual(answered, {
    decision: 'clarify',
    reason: 'unresolved:rule',
    followUp: { pending: ['rule'] },
  })
  assert.equal(progress(answered).replyToken, undefined)
  const draft = { ...reply, status: 'draft', answers: { ...reply.answers, rule: '30 days' } }
  const partial = decide('draft.json', {
    ...request,
    followUp: { ...request.followUp, reply: draft },
  })
  assert.partialDeepStrictEqual(partial, { decision: 'clarify', reason: 'follow-up-reply-draft' })
  assert.equal(progress(partial).replyToken, undefined)
})

test('the documented follow-up example preserves the request and distinguishes a bug', (t) => {
  const { root, cli } = testEnvironment(t)
  const section = followUpSection('Retomar um pedido sem perder o histórico')
  const additional = followUpSection('Medição recebida depois da pergunta')
  const measurements = Array.from(additional.matchAll(/```json\s*([^\x60]+)```/gu))
  assert.equal(measurements.length, 1)
  const measurement = JSON.parse(measurements[0]?.[1] ?? '')
  const blocks = Array.from(section.matchAll(/```json\s*([^\x60]+)```/gu), (match) =>
    JSON.parse(match[1] ?? ''),
  )
  assert.equal(blocks.length, 3)
  const [request, reply, ruling] = blocks
  const decide = (filename: string, value: unknown) => {
    writeFileSync(join(root, filename), JSON.stringify(value), { flag: 'wx' })
    return cli('decide', filename)
  }
  for (const measured of [false, true]) {
    const prefix = measured ? 'measured-' : ''
    const original = measured ? { ...request, observed: 2 } : request
    const first = decide(prefix + 'pergunta.json', original)
    assert.partialDeepStrictEqual(first, { decision: 'clarify', followUp: { pending: ['rule'] } })
    const { requestToken } = progress(first)
    const followUp = { ...original.followUp, reply: { ...reply, requestToken } }
    const second = decide(prefix + 'resposta.json', { ...original, followUp })
    assert.partialDeepStrictEqual(second, { decision: 'clarify', followUp: { pending: [] } })
    const { replyToken } = progress(second)
    const later = { ...followUp, measurement: { ...measurement, requestToken } }
    const updated = progress(decide(prefix + 'captura.json', { ...original, followUp: later }))
    assert.equal(updated.requestToken, requestToken)
    assert.ok(updated.replyToken && updated.replyToken !== replyToken)
    const reviewed = decide(prefix + 'revisado.json', {
      ...original,
      followUp: { ...later, ruling: { ...ruling, replyToken: updated.replyToken } },
    })
    assert.partialDeepStrictEqual(reviewed, {
      decision: 'investigate',
      reason: 'rule-contradicted',
    })
    const final = decide(prefix + 'parecer.json', {
      ...original,
      followUp: { ...followUp, ruling: { ...ruling, replyToken } },
    })
    assert.partialDeepStrictEqual(
      final,
      measured
        ? { decision: 'investigate', reason: 'rule-contradicted' }
        : { decision: 'automate', expected: 3, resolutionToken: replyToken },
    )
    assert.equal(
      readFileSync(join(root, prefix + 'pergunta.json'), 'utf8'),
      JSON.stringify(original),
    )
  }
})

function progress(result: unknown) {
  assert.ok(result && typeof result === 'object' && 'followUp' in result)
  const info = result.followUp
  assert.ok(info && typeof info === 'object' && 'requestToken' in info)
  return {
    requestToken: info.requestToken,
    replyToken: 'replyToken' in info ? info.replyToken : undefined,
  }
}

test('the documented readback probes the same approved record and withholds the final value', (t) => {
  const { base, root, cli } = testEnvironment(t)
  const guide = readFileSync(new URL('../../docs/automacao-projeto.md', import.meta.url), 'utf8')
  const section = guide
    .split('## Comprovar gravação por releitura')[1]
    ?.split('### Confirmar o estado inicial')[0]
  assert.ok(section)
  const blocks = Array.from(section.matchAll(/```json\s*([^\x60]+)```/gu), (match) => match[1])
  assert.equal(blocks.length, 2)
  const [facts, script] = blocks
  assert.ok(facts && script)
  writeFileSync(join(root, 'facts.json'), facts)
  writeFileSync(join(root, 'script.json'), script)
  const workspace = join(base, 'portal-qa')
  cli('project', 'init', workspace)
  cli(
    'project',
    'create',
    workspace,
    'api',
    'alerts',
    'portal',
    'qa1-' + '7'.repeat(64),
    'reviewed',
  )
  const params = [workspace, 'alerts', 'facts.json', 'script.json']
  const view = cli('project', 'preview', ...params)
  const resource = '/preferencias/pessoa-7'
  assert.partialDeepStrictEqual(view, {
    decision: 'preview',
    probe: {
      subject: { stage: 'persistence', target: resource, field: 'avisos' },
      operation: {
        readback: { resource, initial: false },
        request: { method: 'GET', path: resource, status: 200 },
      },
    },
  })
  assert.doesNotMatch(JSON.stringify(view), /"expected":/u)
  assert.partialDeepStrictEqual(cli('project', 'generate', ...params), {
    decision: 'blocked',
    reason: 'control-required',
  })
})

test('the documented confirmation carries the typed initial state through to the actual preview', (t) => {
  const { base, root, cli } = testEnvironment(t)
  const guide = readFileSync(new URL('../../docs/automacao-projeto.md', import.meta.url), 'utf8')
  const section = guide.split('## Comprovar gravação por releitura')[1]?.split('## Conferir')[0]
  assert.ok(section)
  const blocks = Array.from(section.matchAll(/```json\s*([^\x60]+)```/gu), (match) =>
    JSON.parse(match[1] ?? ''),
  )
  assert.equal(blocks.length, 4)
  const [facts, script, question, reply] = blocks
  const save = (extra: object) => {
    const followUp = { ...question.followUp, ...extra }
    writeFileSync(join(root, 'facts.json'), JSON.stringify({ ...facts, ...question, followUp }))
    return cli('decide', 'facts.json')
  }
  const { requestToken } = progress(save({}))
  const confirmed = { ...reply, requestToken }
  const { replyToken } = progress(save({ reply: confirmed }))
  assert.ok(replyToken)
  const ruling = {
    kind: 'decision',
    ref: 'reviews/avisos',
    revision: '2',
    reviewer: 'QA',
    status: 'approved',
    replyToken,
    expected: true,
  }
  const readback = { resource: '/preferencias/pessoa-7', initial: false }
  assert.partialDeepStrictEqual(save({ reply: confirmed, ruling }), {
    decision: 'automate',
    readback,
  })
  const workspace = join(base, 'reviewed-alerts')
  cli('project', 'init', workspace)
  cli(
    'project',
    'create',
    workspace,
    'api',
    'alerts',
    'portal',
    'qa1-' + '7'.repeat(64),
    'reviewed',
  )
  writeFileSync(join(root, 'script.json'), JSON.stringify(script))
  const preview = cli('project', 'preview', workspace, 'alerts', 'facts.json', 'script.json')
  assert.partialDeepStrictEqual(preview, {
    decision: 'preview',
    probe: {
      subject: { stage: 'persistence', target: readback.resource, field: 'avisos' },
      operation: { readback },
    },
  })
  assert.doesNotMatch(JSON.stringify(preview), /"expected":/u)
})
