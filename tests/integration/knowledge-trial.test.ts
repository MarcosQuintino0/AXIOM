import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

function invoke(script: 'benchmark' | 'usage', args: string[], data: string) {
  const source = 'scripts/knowledge-' + script + '/index.ts'
  return spawnSync(process.execPath, ['--import', 'tsx', source, ...args], {
    encoding: 'utf8',
    input: data,
  })
}

test('the diagnostic CLI reports a cause without revealing the target line', () => {
  const data = JSON.stringify([
    {
      query: 'Troca',
      observed: 'Não houve troca.',
      category: 'simple',
      expected: 'correct',
      lines: ['Balcão fechado.', 'A retirada começa ao meio-dia.'],
      required: [2],
    },
  ])
  const reply = invoke('benchmark', ['--study', '--external', '--diagnose'], data)
  assert.equal(reply.status, 0, reply.stderr)
  assert.match(reply.stdout, /no-candidate/)
  assert.doesNotMatch(
    reply.stdout,
    /"(?:line|missing|required|expected|text|query)"|retirada|troca/i,
  )
})

test('anonymous aggregation accepts an empty cohort and rejects raw content without echo', () => {
  const reply = invoke('usage', ['decisions'], '{"expected":3,"rows":[]}')
  assert.equal(reply.status, 0, reply.stderr)
  assert.match(reply.stdout, /"missing":3/)
  assert.match(reply.stdout, /"tokensPerProven":null/)
  for (const data of ['private-canary', '{"expected":1,"rows":[],"extra":"private-canary"}']) {
    const rejected = invoke('usage', ['decisions'], data)
    assert.equal(rejected.status, 1)
    assert.equal(rejected.stdout, '')
    assert.match(rejected.stderr, /Invalid anonymous decision trial/)
    assert.doesNotMatch(rejected.stderr, /private-canary/)
  }
})
