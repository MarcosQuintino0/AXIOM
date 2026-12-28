import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  type Launcher,
  launchProcess,
  type LaunchRequest,
} from '../../src/modules/axiom/advisor.js'
import { type AgentCall, AgentFailure } from '../../src/modules/axiom/claude-agent.js'
import { createCodexAgent } from '../../src/modules/axiom/codex-agent.js'

const SECRET = 'segredo-sintético-7a2f'
const call: AgentCall = {
  role: 'executor',
  system: 'Instrução fixa.',
  context: 'contexto-sintético --model outro',
  schema: { type: 'object', properties: { cases: { type: 'array' } } },
}
const live = () => new AbortController().signal

/** A real child process that writes a scripted answer where the client was told to. */
function synthetic(answer: string | undefined, code = 0) {
  const requests: (LaunchRequest & { schema: string })[] = []
  const launcher: Launcher = (request) => {
    const after = (flag: string) => String(request.args[request.args.indexOf(flag) + 1])
    requests.push({ ...request, schema: readFileSync(after('--output-schema'), 'utf8') })
    const file = JSON.stringify(after('-o'))
    const script = `let input = ''
      process.stdin.on('data', (chunk) => { input += chunk })
      process.stdin.on('end', () => {
        process.stderr.write('${SECRET}')
        const answer = ${JSON.stringify(answer ?? null)}
        if (answer !== null) require('fs').writeFileSync(${file}, answer.replace('INPUT', String(input.includes('contexto-sintético'))))
        process.exitCode = ${code}
      })`
    return launchProcess({ ...request, command: process.execPath, args: ['-e', script] })
  }
  return { requests, agent: createCodexAgent({ launcher }) }
}

test('the schema goes in a private file and the material only by the input', async () => {
  const { agent, requests } = synthetic('{"cases":["INPUT"]}')
  const reply = await agent(call, live())
  assert.deepEqual(reply.answer, { cases: ['true'] })
  const [request] = requests
  assert.ok(request)
  assert.equal(request.command, 'codex')
  assert.deepEqual(JSON.parse(request.schema), call.schema)
  assert.ok(!request.args.join(' ').includes('contexto-sintético'))
  assert.equal(existsSync(request.cwd), false, 'nothing stays on disk')
})

test('a bad answer, a failed client and an empty question are known failures', async () => {
  for (const { agent } of [synthetic('isto não é JSON'), synthetic(undefined), synthetic('{}', 3)])
    await assert.rejects(agent(call, live()), (error: unknown) => {
      assert.ok(error instanceof AgentFailure)
      assert.ok(!error.message.includes(SECRET))
      return true
    })
  const { agent, requests } = synthetic('{}')
  await assert.rejects(agent({ ...call, context: '  ' }, live()), AgentFailure)
  await assert.rejects(agent({ ...call, context: 'a'.repeat(200_001) }, live()), AgentFailure)
  assert.equal(requests.length, 0)
})

test('a cancelled question starts no client', async () => {
  const { agent, requests } = synthetic('{}')
  await assert.rejects(agent(call, AbortSignal.abort()), AgentFailure)
  assert.equal(requests.length, 0)
})
