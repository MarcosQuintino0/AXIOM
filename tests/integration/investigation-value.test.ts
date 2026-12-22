import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

function command(input: string | Buffer) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/engineering/feedback.ts', 'value'],
    {
      input,
      encoding: 'utf8',
      timeout: 15000,
    },
  )
}

test('technical savings alone cannot validate a study with no adjudication or human timing', () => {
  const candidate = { tokens: 1, ms: 1, usdMicros: 0, humanMs: null }
  const control = { tokens: 4, ms: 4, usdMicros: 2, humanMs: null }
  const input = {
    schema: 'investigation-value/1',
    discovery: null,
    continuity: null,
    memory: { criticalChecks: null, criticalErrors: null },
    deliveries: Array.from({ length: 10 }, (_, i) => ({ delivery: i + 1, control, candidate })),
  }
  const result = command(JSON.stringify(input))
  assert.equal(result.status, 0, result.stderr)
  const report: unknown = JSON.parse(result.stdout)
  assert.ok(report && typeof report === 'object')
  assert.ok('met' in report && report.met === 6)
  assert.ok('total' in report && report.total === 12)
  assert.ok('targetReached' in report && report.targetReached === false)
  assert.ok('last' in report)
  assert.deepEqual(report.last, {
    control: { tokens: 40, ms: 40, usdMicros: 20, humanMs: null },
    candidate: { tokens: 10, ms: 10, usdMicros: 0, humanMs: null },
  })
})

test('invalid, non-UTF8 and oversized studies fail without echoing input', () => {
  for (const input of [
    '"private-example" invalid',
    Buffer.from([255]),
    'private-example' + ' '.repeat(65536),
  ]) {
    const result = command(input)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.doesNotMatch(result.stderr, /private-example/)
    assert.match(result.stderr, /Invalid study JSON|Study exceeds size limit/)
  }
})
