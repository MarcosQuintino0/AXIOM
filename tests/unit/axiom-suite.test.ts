import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'

import type { Command } from '../../src/modules/axiom/command.js'
import { runSuite } from '../../src/modules/axiom/suite.js'

const folder = mkdtempSync(join(tmpdir(), 'axiom-suite-test-'))
const server = createServer((_, response) => response.end('ok'))
let base = ''
before(async () => {
  const cli = join(folder, 'node_modules', '@playwright', 'test')
  mkdirSync(cli, { recursive: true })
  writeFileSync(join(cli, 'cli.js'), '')
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address && typeof address === 'object') base = 'http://127.0.0.1:' + address.port
})
after(() => {
  server.close()
  rmSync(folder, { recursive: true, force: true })
})

const passing = (name: string) => `<testcase name="${name}" time="1"/>`
const failing = (name: string, expected = '400', received = '201') =>
  `<testcase name="${name}"><failure message="m"><![CDATA[Expected: ${expected}\nReceived: ${received}]]></failure></testcase>`

interface Call {
  args: readonly string[]
  env: NodeJS.ProcessEnv
  report: string
}
/** Writes one report per round, as Playwright would. */
function playwright(...rounds: (string | undefined)[]) {
  const calls: Call[] = []
  const command: Command = async (_, args, options) => {
    const report = options?.env?.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? ''
    const body = rounds[calls.length]
    calls.push({ args, env: options?.env ?? {}, report })
    if (body !== undefined) writeFileSync(report, `<testsuites>${body}</testsuites>`)
    return { code: 0, stdout: Buffer.alloc(0), stderr: '' }
  }
  return { command, calls }
}
const request = (tests: string[], over: Record<string, unknown> = {}) => ({
  folder,
  base,
  tests,
  signal: new AbortController().signal,
  ...over,
})
async function statusOf(first: string, second = first) {
  const [result] = await runSuite(request(['grupo › t']), playwright(first, second).command)
  return result?.status
}

test('two equal readings decide; anything else is unknown', async () => {
  assert.equal(await statusOf(passing('grupo › t')), 'passed')
  assert.equal(await statusOf(failing('grupo › t')), 'failed')
  assert.equal(await statusOf(passing('grupo › t'), failing('grupo › t')), 'unknown')
  assert.equal(await statusOf(failing('grupo › t'), failing('grupo › t', '400', '500')), 'unknown')
  assert.equal(await statusOf(failing('grupo › t'), ''), 'unknown')
  assert.equal(await statusOf(passing('other')), 'unknown')
  const lost = '<testcase name="grupo › t"><failure message="ECONNREFUSED">x</failure></testcase>'
  assert.equal(await statusOf(lost), 'unknown')
  const skipped = '<testcase name="grupo › t"><skipped/></testcase>'
  assert.equal(await statusOf(skipped), 'unknown')
  const [none] = await runSuite(request(['t']), playwright(undefined, undefined).command)
  assert.equal(none?.status, 'unknown')
})

test('nothing runs when the tests are not installed or the product is silent', async () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ folder: '' }, /não estão instalados/],
    [{ folder: join(folder, 'missing') }, /não estão instalados/],
    [{ base: '' }, /não respondeu/],
    [{ base: 'http://127.0.0.1:1' }, /não respondeu/],
  ]
  for (const [over, reason] of cases) {
    const fake = playwright()
    const [result] = await runSuite(request(['t'], over), fake.command)
    assert.equal(fake.calls.length, 0)
    assert.equal(result?.status, 'unknown')
    assert.match(result?.steps.join(' ') ?? '', reason)
  }
})

test('secrets never reach the tests and the temporary area is removed', async (context) => {
  const names = ['GITLAB_TOKEN', 'GITHUB_TOKEN', 'GH_TOKEN', 'ANTHROPIC_API_KEY', 'ZOHO_TOKEN']
  const before = names.map((name) => [name, process.env[name]] as const)
  context.after(() => {
    for (const [name, value] of before)
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
  })
  for (const name of names) process.env[name] = 'synthetic-value'
  const fake = playwright(passing('t'), passing('t'))
  await runSuite(request(['t']), fake.command)
  assert.equal(fake.calls.length, 2)
  for (const { env, report } of fake.calls) {
    assert.deepEqual(
      names.filter((name) => name in env),
      [],
    )
    assert.equal(env.CI, '1')
    assert.ok(!existsSync(dirname(report)))
  }
})

test('names are literal in the filter and an abort stops after the first round', async () => {
  const fake = playwright(passing('a'), passing('a'))
  await runSuite(request(['grupo › soma (1+1) [x]?']), fake.command)
  const args = fake.calls[0]?.args ?? []
  const filter = new RegExp(String(args[args.indexOf('--grep') + 1]))
  assert.ok(filter.test('api soma (1+1) [x]?'))
  assert.ok(!filter.test('api soma 11 x'))
  const controller = new AbortController()
  let rounds = 0
  const command: Command = async () => {
    rounds++
    controller.abort()
    return { code: -1, stdout: Buffer.alloc(0), stderr: '' }
  }
  await assert.rejects(runSuite(request(['t'], { signal: controller.signal }), command))
  assert.equal(rounds, 1)
})

test('with no chosen test nothing runs, instead of the whole suite', async () => {
  const fake = playwright(passing('a'), passing('a'))
  assert.deepEqual(await runSuite(request([]), fake.command), [])
  assert.equal(fake.calls.length, 0)
})

test('a failure in another browser project is not reported as passed', async () => {
  const both = passing('t') + failing('t')
  const [result] = await runSuite(request(['t']), playwright(both, both).command)
  assert.notEqual(result?.status, 'passed')
})

test('a failed test is never passed, even when the two texts look equal', async () => {
  assert.notEqual(await statusOf(failing('grupo › t', '200', '200')), 'passed')
})
