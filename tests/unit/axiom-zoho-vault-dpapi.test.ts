import assert from 'node:assert/strict'
import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process'
import { test } from 'node:test'

import { dpapi, type Host } from '../../src/modules/axiom/zoho/vault-dpapi.js'
import { VaultError } from '../../src/modules/axiom/zoho/vault-store.js'

const prefix = '01000000d08c9ddf0115d1118c7a00c04fc297eb'
const scope = Buffer.alloc(32, 7)
const plain = Buffer.from('synthetic-private-content')
const failed = (error: unknown) =>
  error instanceof VaultError &&
  error.message === 'A proteção de dados do Windows falhou.' &&
  error.cause === undefined

interface Call {
  executable: string
  args: string[]
  options: SpawnOptions
  child: ChildProcess
}

/** Replace PowerShell with a Node child that runs `body` through the same private pipes. */
function fake(body: string, overrides: Partial<Host> = {}) {
  const calls: Call[] = []
  const cipher = dpapi({
    platform: 'win32',
    systemRoot: 'C:\\Windows',
    launch: (executable, args, options) => {
      const child = spawn(process.execPath, ['-e', body], {
        stdio: options.stdio ?? 'pipe',
        windowsHide: true,
      })
      calls.push({ executable, args, options, child })
      return child
    },
    ...overrides,
  })
  return { cipher, calls }
}

const collect = (then: string) =>
  `const all = []; process.stdin.on('data', (part) => all.push(part)); process.stdin.on('end', () => { const frame = Buffer.concat(all); if(frame.readUInt32LE(0) !== frame.length - 36) process.exit(2); const input = frame.subarray(4); ${then} })`
const echo = collect(
  `process.stdout.write(Buffer.concat([Buffer.from('${prefix}', 'hex'), input]))`,
)

test('private data travels only through standard input and output', async () => {
  const { cipher, calls } = fake(echo)
  const sealed = await cipher.protect(plain, scope)
  assert.deepEqual(sealed, Buffer.concat([Buffer.from(prefix, 'hex'), scope, plain]))
  const [call] = calls
  assert.ok(call)
  assert.equal(call.executable, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  assert.deepEqual(call.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command'])
  assert.match(
    call.args[4] ?? '',
    /ProtectedData\]::Protect\(.*CurrentUser|CurrentUser.*::Protect\(/,
  )
  assert.match(call.args[4] ?? '', /ReadUInt32.*ReadBytes\(32\).*ReadBytes\(\$length\)/)
  assert.deepEqual(call.options, {
    cwd: 'C:\\Windows\\System32',
    env: { SystemRoot: 'C:\\Windows', windir: 'C:\\Windows', Path: 'C:\\Windows\\System32' },
    shell: false,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  for (const form of ['utf8', 'base64', 'hex'] as const)
    assert.ok(!JSON.stringify([call.args, call.options]).includes(plain.toString(form)))
})

test('the script stays the same for any data and changes only with the operation', async () => {
  const { cipher, calls } = fake(collect('process.stdout.write(input.subarray(32))'))
  assert.deepEqual(await cipher.unprotect(plain, scope), plain)
  assert.deepEqual(await cipher.unprotect(Buffer.from('other'), scope), Buffer.from('other'))
  assert.deepEqual(calls[0]?.args, calls[1]?.args)
  assert.match(calls[0]?.args[4] ?? '', /::Unprotect\(/)
})

test('an output that is not a DPAPI blob is never accepted as protected', async () => {
  const { cipher } = fake(collect('process.stdout.write(input)'))
  await assert.rejects(cipher.protect(plain, scope), failed)
})

test('failed, empty or excessive child results reject with the same fixed message', async () => {
  const bodies = [
    collect(`process.stdout.write(input, () => process.exit(1))`),
    collect(''),
    'process.exit(3)',
    collect('process.stdout.write(Buffer.alloc(300000))'),
  ]
  for (const body of bodies) await assert.rejects(fake(body).cipher.unprotect(plain, scope), failed)
})

test('a child that never answers is stopped at the time limit', async () => {
  const { cipher, calls } = fake('setInterval(() => {}, 1000)', { timeoutMs: 50 })
  await assert.rejects(cipher.protect(plain, scope), failed)
  assert.equal(calls[0]?.child.killed, true)
})

test('launch failures do not expose the original error', async () => {
  const thrown = fake('', {
    launch: () => {
      throw new Error('synthetic-private-content')
    },
  })
  await assert.rejects(thrown.cipher.protect(plain, scope), failed)
  // The Node executable is a file, so the child cannot use it as its working directory.
  const invalidDirectory = fake('', {
    launch: (_executable, _args, options) =>
      spawn(process.execPath, ['--version'], {
        cwd: process.execPath,
        stdio: options.stdio ?? 'pipe',
      }),
  })
  await assert.rejects(invalidDirectory.cipher.protect(plain, scope), failed)
})

test('other systems and untrusted Windows folders never start a process', async () => {
  const other = fake(echo, { platform: 'linux' })
  await assert.rejects(other.cipher.protect(plain, scope), /só está disponível no Windows/)
  assert.equal(other.calls.length, 0)
  const roots = [undefined, '', 'Windows', 'C:\\Temp', '\\\\server\\Windows', 'C:\\Windows\\..\\x']
  for (const systemRoot of roots) {
    const { cipher, calls } = fake(echo, { systemRoot })
    await assert.rejects(cipher.unprotect(plain, scope), failed)
    assert.equal(calls.length, 0)
  }
})

test('sizes outside the contract are refused before starting a process', async () => {
  const { cipher, calls } = fake(echo)
  await assert.rejects(cipher.protect(Buffer.alloc(0), scope), failed)
  await assert.rejects(cipher.protect(Buffer.alloc(64 * 1024 + 1), scope), failed)
  await assert.rejects(cipher.protect(plain, Buffer.alloc(31)), failed)
  assert.equal(calls.length, 0)
})
