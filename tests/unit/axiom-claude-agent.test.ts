import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'

import {
  type Launcher,
  launchProcess,
  type LaunchRequest,
} from '../../src/modules/axiom/advisor.js'
import {
  type AgentCall,
  AgentFailure,
  createClaudeAgent,
} from '../../src/modules/axiom/claude-agent.js'

const SECRET = 'segredo-sintético-5c1d'
const call: AgentCall = {
  role: 'executor',
  system: 'Instrução fixa.',
  context: 'contexto-sintético --model outro',
  schema: { type: 'object' },
  budgetUsd: 0.5,
}
const live = () => new AbortController().signal

/** A real child process that echoes a scripted result, so that stdin and exit codes are real. */
function synthetic(result: unknown, code = 0) {
  const requests: LaunchRequest[] = []
  const body = typeof result === 'string' ? result : JSON.stringify(result)
  const script = `let input = ''
    process.stdin.on('data', (chunk) => { input += chunk })
    process.stdin.on('end', () => {
      process.stderr.write('${SECRET}')
      process.stdout.write(${JSON.stringify(body)}.replace('INPUT', input.length > 0 ? 'lido' : 'vazio'))
      process.exitCode = ${code}
    })`
  const launcher: Launcher = (request) => {
    requests.push(request)
    return launchProcess({ ...request, command: process.execPath, args: ['-e', script] })
  }
  return { requests, agent: createClaudeAgent({ launcher }) }
}

const success = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'Comentário INPUT',
  structured_output: { analysis: 'Texto  do agente' },
  session_id: 'sessao-1',
  total_cost_usd: 0.02,
  duration_ms: 1200,
  modelUsage: { 'claude-sonnet-5-6-20261001': {} },
}

test('a structured answer keeps its words, its remark and its metadata', async () => {
  const { agent, requests } = synthetic(success)
  const reply = await agent(call, live())
  assert.deepEqual(reply.answer, { analysis: 'Texto  do agente' })
  assert.deepEqual(JSON.parse(reply.text), reply.answer)
  assert.equal(reply.remark, 'Comentário lido')
  assert.equal(reply.model, 'claude-sonnet-5-6-20261001')
  assert.equal(reply.session, 'sessao-1')
  assert.equal(reply.costUsd, 0.02)

  const [request] = requests
  assert.ok(request)
  const after = (flag: string) => request.args[request.args.indexOf(flag) + 1]
  assert.equal(request.command, 'claude')
  assert.equal(after('--tools'), '')
  assert.equal(after('--effort'), 'medium')
  assert.equal(after('--max-budget-usd'), '0.50')
  assert.equal(after('--model'), 'claude-sonnet-5-6')
  for (const flag of ['--restricted', '--safe-mode', '--strict-mcp-config'])
    assert.ok(request.args.includes(flag), flag)
  assert.ok(!request.args.join(' ').includes('contexto-sintético'))
  assert.equal(existsSync(request.cwd), false)
})

test('a JSON result without the structured field is still the answer of the agent', async () => {
  const { structured_output: _omitted, ...plain } = success
  const { agent } = synthetic({ ...plain, result: '{"analysis":"A"}', total_cost_usd: undefined })
  const reply = await agent({ ...call, role: 'coordinator' }, live())
  assert.deepEqual(reply.answer, { analysis: 'A' })
  assert.equal(reply.remark, '')
  assert.equal(reply.costUsd, undefined)
})

const failures: [string, unknown, number, RegExp, number | undefined][] = [
  [
    'the budget',
    { ...success, subtype: 'error_max_budget_usd', is_error: true },
    1,
    /limite de custo/,
    0.02,
  ],
  [
    'the format',
    { ...success, subtype: 'error_max_structured_output_retries', is_error: true },
    1,
    /formato pedido/,
    0.02,
  ],
  [
    'the login',
    { ...success, is_error: true, result: `Please run /login ${SECRET}` },
    1,
    /não está autenticado/,
    0.02,
  ],
  ['another refusal', { ...success, is_error: true, result: SECRET }, 0, /sem resposta/, 0.02],
  ['prose', { ...success, structured_output: undefined }, 0, /formato pedido/, 0.02],
  ['an unreadable output', SECRET, 1, /não pôde ser lida/, undefined],
]
for (const [name, result, code, message, cost] of failures)
  test(`a failure by ${name} has a safe sentence and its cost`, async () => {
    await assert.rejects(synthetic(result, code).agent(call, live()), (error: unknown) => {
      assert.ok(error instanceof AgentFailure)
      assert.match(error.message, message)
      assert.equal(error.costUsd, cost)
      assert.equal(error.cause, undefined)
      assert.ok(!String(error.stack).includes(SECRET))
      return true
    })
  })

test('an aborted or empty call never starts a process', async () => {
  const { agent, requests } = synthetic(success)
  await assert.rejects(agent(call, AbortSignal.abort()), /cancelada/)
  await assert.rejects(agent({ ...call, context: ' ' }, live()), /contexto/)
  assert.equal(requests.length, 0)
})
