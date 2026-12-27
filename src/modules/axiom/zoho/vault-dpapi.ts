import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process'
import { win32 } from 'node:path'

import { type Cipher, VaultError } from './vault-store.js'

type Launch = (executable: string, args: string[], options: SpawnOptions) => ChildProcess
type Operation = 'Protect' | 'Unprotect'

/** Operating system details that contract tests replace. */
export interface Host {
  platform: string
  systemRoot: string | undefined
  launch: Launch
  timeoutMs: number
}

const maxBytes = 64 * 1024
const scopeBytes = 32
// Every DPAPI blob starts with its version and the identifier of the default provider.
const blobPrefix = Buffer.from('01000000d08c9ddf0115d1118c7a00c04fc297eb', 'hex')

/**
 * The script is constant. Standard input carries the data length, 32 bytes of scope and the data.
 * Reading exactly one message avoids waiting for other pipe handles to close.
 * Standard output carries only the result. The strong name loads the .NET library from the
 * system cache, without modules or files on disk.
 */
const script = (operation: Operation) =>
  [
    `$ErrorActionPreference = 'Stop';`,
    `try {`,
    `[void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a');`,
    `$reader = [IO.BinaryReader]::new([Console]::OpenStandardInput());`,
    `$length = $reader.ReadUInt32();`,
    `if ($length -lt 1 -or $length -gt ${maxBytes}) { exit 1 };`,
    `$scope = $reader.ReadBytes(${scopeBytes});`,
    `$data = $reader.ReadBytes($length);`,
    `if ($scope.Length -ne ${scopeBytes} -or $data.Length -ne $length) { exit 1 };`,
    `$user = [Security.Cryptography.DataProtectionScope]::CurrentUser;`,
    `$result = [Security.Cryptography.ProtectedData]::${operation}($data, $scope, $user);`,
    `$output = [Console]::OpenStandardOutput();`,
    `$output.Write($result, 0, $result.Length);`,
    `$output.Flush();`,
    `exit 0 } catch { exit 1 }`,
  ].join(' ')

/** Protect data with Windows DPAPI for the current user. Other systems always reject. */
export function dpapi(overrides: Partial<Host> = {}): Cipher {
  const host: Host = {
    platform: process.platform,
    systemRoot: process.env.SystemRoot,
    launch: spawn,
    timeoutMs: 30_000,
    ...overrides,
  }
  return {
    protect: async (plain, scope) => {
      const sealed = await run(host, 'Protect', plain, scope)
      if (!sealed.subarray(0, blobPrefix.length).equals(blobPrefix)) throw failure()
      return sealed
    },
    unprotect: (sealed, scope) => run(host, 'Unprotect', sealed, scope),
  }
}

const failure = () => new VaultError('A proteção de dados do Windows falhou.')

/** Accept only a Windows folder at the root of a drive, never a location chosen elsewhere. */
function trustedRoot(host: Host) {
  if (host.platform !== 'win32')
    throw new VaultError('A conexão Zoho protegida só está disponível no Windows.')
  if (!host.systemRoot || !/^[a-z]:\\windows$/i.test(host.systemRoot)) throw failure()
  return host.systemRoot
}

function start(host: Host, operation: Operation) {
  const root = trustedRoot(host)
  const system = win32.join(root, 'System32')
  const folder = win32.join(system, 'WindowsPowerShell', 'v1.0')
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script(operation)]
  try {
    return host.launch(win32.join(folder, 'powershell.exe'), args, {
      cwd: system,
      // Nothing is inherited: profilers, module paths and credentials stay out of the child.
      env: { SystemRoot: root, windir: root, Path: system },
      shell: false,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
  } catch {
    throw failure()
  }
}

async function run(host: Host, operation: Operation, data: Buffer, scope: Buffer) {
  if (scope.length !== scopeBytes || !data.length || data.length > maxBytes) throw failure()
  const child = start(host, operation)
  const input = Buffer.concat([Buffer.alloc(4), scope, data])
  input.writeUInt32LE(data.length, 0)
  try {
    return await exchange(child, input, host.timeoutMs)
  } finally {
    input.fill(0)
  }
}

function exchange(child: ChildProcess, input: Buffer, timeoutMs: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    const fail = () => {
      clearTimeout(timer)
      child.kill()
      reject(failure())
    }
    const timer = setTimeout(fail, timeoutMs)
    child.once('error', fail)
    child.stdout?.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxBytes) fail()
      else chunks.push(chunk)
    })
    child.once('close', (code) => {
      if (code !== 0 || !size || size > maxBytes) return fail()
      clearTimeout(timer)
      resolve(Buffer.concat(chunks))
    })
    // A child that exits early breaks the pipe. Its exit code decides the result.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input)
  })
}
