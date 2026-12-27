import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'

import {
  advise,
  type AdvisorSettings,
  createAdvisor,
  createProcessLauncher,
  type Launcher,
  launchProcess,
  type LaunchRequest,
} from '../../src/modules/axiom/advisor.js'
import { createClaudeAgent } from '../../src/modules/axiom/claude-agent.js'

const CONTEXT = 'contexto sintético-7f3a'
const SECRET = 'segredo-sintético-91bc'

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough()
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly signals: string[] = []

  constructor(private readonly closesOnKill: boolean) {
    super()
  }

  kill(signal?: NodeJS.Signals): boolean {
    this.signals.push(signal ?? 'SIGTERM')
    if (this.closesOnKill) setImmediate(() => this.emit('close', null))
    return true
  }

  exit(stdout: string | Buffer = '', code = 0): void {
    this.stdout.end(stdout)
    setImmediate(() => this.emit('close', code))
  }
}

type Behaviour = (child: FakeChild, request: LaunchRequest) => void

function fake(behaviour: Behaviour, closesOnKill = true) {
  const calls: { request: LaunchRequest; child: FakeChild; input: string }[] = []
  const launcher: Launcher = (request) => {
    const child = new FakeChild(closesOnKill)
    const call = { request, child, input: '' }
    calls.push(call)
    child.stdin.setEncoding('utf8')
    child.stdin.on('data', (chunk: string) => (call.input += chunk))
    child.stdin.on('end', () => behaviour(child, request))
    return child
  }
  return { launcher, calls }
}

function claudeJson(extra: Record<string, unknown> = {}): string {
  const base = { type: 'result', subtype: 'success', is_error: false, result: ' Riscos. ' }
  return JSON.stringify({ ...base, ...extra })
}

function outputPath(request: LaunchRequest): string {
  return request.args[request.args.indexOf('-o') + 1] ?? ''
}

function codexWrites(content: string | Buffer): Behaviour {
  return (child, request) => {
    writeFileSync(outputPath(request), content)
    child.exit('progresso')
  }
}

function live(): AbortSignal {
  return new AbortController().signal
}

async function rejectsSafely(promise: Promise<string>, message: RegExp): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error)
    assert.match(error.message, message)
    assert.equal(error.cause, undefined)
    for (const hidden of [CONTEXT, SECRET]) assert.ok(!String(error.stack).includes(hidden))
    return true
  })
}

async function fails(behaviour: Behaviour, message: RegExp, settings: AdvisorSettings = {}) {
  const { launcher, calls } = fake(behaviour)
  const advisor = createAdvisor({ ...settings, launcher })
  await rejectsSafely(advisor('claude', CONTEXT, live()), message)
  assert.equal(existsSync(calls[0]?.request.cwd ?? ''), false)
  return calls
}

test('mission roles select the restricted client and task outside untrusted ticket text', async () => {
  const { launcher, calls } = fake((child) => child.exit(claudeJson()))
  const context = JSON.stringify({ role: 'coordinator', title: '--model other' })
  for (const assignment of ['executor', 'reviewer', 'coordinator'] as const) {
    const consult = createAdvisor({ assignment, launcher })
    assert.equal(await consult('claude', context, live()), 'Riscos.')
  }
  assert.equal(calls.length, 3)
  for (const [index, call] of calls.entries()) {
    const { args } = call.request
    assert.deepEqual(args.slice(-2), [
      '--model',
      index === 2 ? 'claude-opus-5-6' : 'claude-sonnet-5-6',
    ])
    assert.equal(args[args.indexOf('--tools') + 1], '')
    assert.ok(args.includes('--restricted') && args.includes('--strict-mcp-config'))
    assert.ok(!args.join(' ').includes('other'))
    assert.ok(call.input.includes(context))
  }
  assert.match(calls[0]?.input ?? '', /verificações reproduzíveis/)
  assert.match(calls[1]?.input ?? '', /revisão independente/)
  assert.match(calls[2]?.input ?? '', /impactos diretos e indiretos/)
  const codex = fake(codexWrites('Sugestão'))
  const review = createAdvisor({ assignment: 'reviewer', launcher: codex.launcher })
  await review('codex', context, live())
  assert.match(codex.calls[0]?.input ?? '', /revisão independente/)
  assert.ok(codex.calls[0]?.request.args.includes('read-only'))
  assert.ok(!codex.calls[0]?.request.args.includes('--model'))
})

test('claude receives fixed arguments and the delimited context over stdin', async () => {
  const { launcher, calls } = fake((child) => child.exit(claudeJson()))
  assert.equal(await advise('claude', CONTEXT, live(), launcher), 'Riscos.')
  const call = calls[0]
  assert.ok(call)
  assert.equal(call.request.command, 'claude')
  assert.deepEqual(call.request.args, [
    '-p',
    '--restricted',
    '--tools',
    '',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--output-format',
    'json',
  ])
  const marker = /<(DADOS-[0-9a-f-]+)>\n/.exec(call.input)?.[1]
  assert.ok(marker)
  assert.ok(call.input.includes(`<${marker}>\n${CONTEXT}\n</${marker}>`))
  assert.match(call.input, /não confiável/)
  assert.match(call.input, /Não afirme que algum teste foi executado/)
  assert.match(basename(call.request.cwd), /^axiom-advisor-/)
  assert.equal(existsSync(call.request.cwd), false)
})

test('codex receives fixed arguments and answers through a file in its own directory', async () => {
  const { launcher, calls } = fake(codexWrites('Cenários.\n'))
  const advisor = createAdvisor({ launcher })
  assert.equal(await advisor('codex', CONTEXT, live()), 'Cenários.')
  assert.equal(await advisor('codex', CONTEXT, live()), 'Cenários.')
  const [first, second] = calls
  assert.ok(first && second)
  assert.notEqual(first.request.cwd, second.request.cwd)
  assert.equal(first.request.command, 'codex')
  const disabled = ['plugins', 'apps', 'hooks', 'multi_agent', 'shell_tool', 'unified_exec']
  assert.deepEqual(first.request.args, [
    'exec',
    '--skip-git-repo-check',
    '--ephemeral',
    '--sandbox',
    'read-only',
    '--ignore-user-config',
    ...disabled.flatMap((feature) => ['--disable', feature]),
    '-c',
    'web_search="disabled"',
    '-o',
    join(first.request.cwd, 'answer.txt'),
    '-',
  ])
  assert.ok(first.input.includes(CONTEXT))
  assert.ok(!first.request.args.join(' ').includes(CONTEXT))
  assert.equal(existsSync(first.request.cwd), false)
})

test('only allowlisted variables reach the child, case-insensitively on Windows', async () => {
  const environment = {
    Path: 'caminho',
    PATH: 'duplicado',
    userprofile: 'perfil',
    SystemRoot: 'raiz',
    HOME: undefined,
    ANTHROPIC_API_KEY: SECRET,
    OPENAI_API_KEY: SECRET,
    GITLAB_TOKEN: SECRET,
    NODE_OPTIONS: SECRET,
  }
  const seen = async (platform: NodeJS.Platform) => {
    const { launcher, calls } = fake((child) => child.exit(claudeJson()))
    await createAdvisor({ launcher, environment, platform })('claude', CONTEXT, live())
    return calls[0]?.request.env
  }
  assert.deepEqual(await seen('win32'), {
    Path: 'caminho',
    userprofile: 'perfil',
    SystemRoot: 'raiz',
  })
  assert.deepEqual(await seen('linux'), { PATH: 'duplicado' })
})

test('invalid requests never start a process', async () => {
  const { launcher, calls } = fake((child) => child.exit(claudeJson()))
  const controller = new AbortController()
  controller.abort()
  await rejectsSafely(advise('claude', CONTEXT, controller.signal, launcher), /cancelada/)
  await rejectsSafely(advise('claude', '  ', live(), launcher), /contexto/)
  await rejectsSafely(advise('codex', 'á'.repeat(60_001), live(), launcher), /contexto/)
  assert.equal(calls.length, 0)
})

test('abort, timeout and oversized output kill the child and clean up', async () => {
  const controller = new AbortController()
  const aborted = fake(() => controller.abort())
  await rejectsSafely(advise('claude', CONTEXT, controller.signal, aborted.launcher), /cancelada/)
  assert.deepEqual(aborted.calls[0]?.child.signals, ['SIGKILL'])
  assert.equal(existsSync(aborted.calls[0]?.request.cwd ?? ''), false)

  const slow = await fails(() => undefined, /tempo limite/, { timeoutMs: 20 })
  assert.deepEqual(slow[0]?.child.signals, ['SIGKILL'])

  const large = await fails((child) => child.stdout.write(Buffer.alloc(1_048_577)), /tamanho/)
  assert.deepEqual(large[0]?.child.signals, ['SIGKILL'])
})

test('a child that ignores the kill is abandoned after the grace period', async () => {
  const { launcher, calls } = fake(() => undefined, false)
  const advisor = createAdvisor({ launcher, timeoutMs: 10, killGraceMs: 10 })
  await rejectsSafely(advisor('codex', CONTEXT, live()), /tempo limite/)
  assert.equal(calls[0]?.child.stdout.destroyed, true)
  assert.equal(existsSync(calls[0]?.request.cwd ?? ''), false)
})

test('process failures report a fixed message', async () => {
  await fails((child) => {
    child.stderr.write(SECRET)
    child.exit(claudeJson(), 1)
  }, /Não foi possível executar/)
  await fails((child) => child.emit('error', new Error(SECRET)), /Não foi possível executar/)
  await fails((child) => child.stdout.destroy(new Error(SECRET)), /Não foi possível executar/)
  const throwing: Launcher = () => {
    throw new Error(SECRET)
  }
  await rejectsSafely(advise('claude', CONTEXT, live(), throwing), /Não foi possível executar/)
})

test('claude output must be a successful, non-empty JSON result', async () => {
  const outputs: (string | Buffer)[] = [
    '',
    SECRET,
    'null',
    '[]',
    claudeJson({ type: 'other' }),
    claudeJson({ is_error: true, result: SECRET }),
    claudeJson({ subtype: 'error_max_turns' }),
    claudeJson({ result: 7 }),
    claudeJson({ result: '   ' }),
    Buffer.from([0xff, 0xfe]),
  ]
  for (const output of outputs) await fails((child) => child.exit(output), /vazia ou inválida/)
  await fails((child) => child.exit(claudeJson({ result: 'a'.repeat(262_145) })), /tamanho/)
})

test('codex output must be a bounded, non-empty regular file', async () => {
  const cases: [Behaviour, RegExp][] = [
    [(child) => child.exit(SECRET), /vazia ou inválida/],
    [codexWrites(' \n'), /vazia ou inválida/],
    [codexWrites(Buffer.from([0xff])), /vazia ou inválida/],
    [codexWrites('a'.repeat(262_145)), /tamanho/],
    [
      (child, request) => {
        mkdirSync(outputPath(request))
        child.exit()
      },
      /vazia ou inválida/,
    ],
  ]
  for (const [behaviour, message] of cases) {
    const { launcher, calls } = fake(behaviour)
    await rejectsSafely(createAdvisor({ launcher })('codex', CONTEXT, live()), message)
    assert.equal(existsSync(calls[0]?.request.cwd ?? ''), false)
  }
})

function synthetic(script: string, command = process.execPath): Launcher {
  return (request) => launchProcess({ ...request, command, args: ['-e', script] })
}

test('the default launcher runs a real child with stdin and no shell', async () => {
  const script = `let text = ''
    process.stdin.on('data', (chunk) => { text += chunk })
    process.stdin.on('end', () => process.stdout.write(JSON.stringify({
      type: 'result', subtype: 'success', is_error: false, result: text })))`
  const answer = await advise('claude', CONTEXT, live(), synthetic(script))
  assert.ok(answer.includes(CONTEXT))
})

test('the default launcher handles real timeouts, exit codes and spawn errors', async () => {
  const idle = createAdvisor({ launcher: synthetic('setInterval(() => {}, 1000)'), timeoutMs: 200 })
  await rejectsSafely(idle('claude', CONTEXT, live()), /tempo limite/)
  const failing = synthetic('process.exit(3)')
  await rejectsSafely(advise('claude', CONTEXT, live(), failing), /Não foi possível executar/)
  const absent = synthetic('', join(tmpdir(), 'axiom-executavel-inexistente'))
  await rejectsSafely(advise('claude', CONTEXT, live(), absent), /Não foi possível executar/)
})

test('executable resolution rejects script shims and missing or relative entries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'axiom-advisor-test-'))
  try {
    writeFileSync(join(directory, 'claude.cmd'), '@echo off\n')
    const advisor = (platform: NodeJS.Platform, path: string) =>
      createAdvisor({
        launcher: createProcessLauncher(platform),
        environment: { PATH: path },
        platform,
      })
    const windows = advisor('win32', `relativo;"${directory}"`)
    await rejectsSafely(windows('claude', CONTEXT, live()), /apenas como script/)
    await rejectsSafely(windows('codex', CONTEXT, live()), /não foi encontrado/)
    const relative = advisor('win32', 'relativo')
    await rejectsSafely(relative('claude', CONTEXT, live()), /não foi encontrado/)
    const linux = advisor('linux', '')
    await rejectsSafely(linux('claude', CONTEXT, live()), /não foi encontrado/)
    // A file that is not a valid program proves the .exe is preferred over the shim.
    writeFileSync(join(directory, 'claude.exe'), 'sintético')
    await rejectsSafely(windows('claude', CONTEXT, live()), /Não foi possível executar/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('a mission client can finish hours later and is still cancellable', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const elapsed = () => t.mock.timers.tick(4 * 60 * 60 * 1000)
  const answer = fake((child) => {
    elapsed()
    child.exit(claudeJson({ structured_output: { ok: true }, total_cost_usd: 42 }))
  })
  const agent = createClaudeAgent({ launcher: answer.launcher })
  const reply = await agent(
    { role: 'executor', system: 'System', context: CONTEXT, schema: {} },
    live(),
  )
  assert.equal(reply.costUsd, 42)
  assert.deepEqual(answer.calls[0]?.child.signals, [])
  assert.ok(!answer.calls[0]?.request.args.includes('--max-budget-usd'))

  const suggestion = fake((child) => {
    elapsed()
    child.exit(claudeJson())
  })
  const adviseWithoutRole = createAdvisor({ launcher: suggestion.launcher })
  assert.equal(await adviseWithoutRole('claude', CONTEXT, live()), 'Riscos.')
  for (const client of ['claude', 'codex'] as const) {
    const controller = new AbortController()
    const slow = fake(() => {
      elapsed()
      controller.abort()
    })
    const consult = createAdvisor({ assignment: 'reviewer', launcher: slow.launcher })
    await assert.rejects(
      consult(client, CONTEXT, controller.signal),
      /cancelada|interrompida|cancelado/,
    )
    assert.deepEqual(slow.calls[0]?.child.signals, ['SIGKILL'])
  }
})
