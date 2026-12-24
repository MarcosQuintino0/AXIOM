import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'

import type { ToolPlan } from './types.js'

export interface ContainerResult {
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  command: string
  digest: string
  stdout: string
  stderr: string
}

const MAX_CAPTURE = 200_000

/** True when the Docker CLI answers. Without it every container tool is reported as unavailable. */
export function dockerAvailable(): boolean {
  try {
    execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], {
      stdio: 'ignore',
      timeout: 15_000,
    })
    return true
  } catch {
    return false
  }
}

/** True when the image is already present locally, so a run needs no pull. */
export function imagePresent(image: string): boolean {
  try {
    execFileSync('docker', ['image', 'inspect', image], { stdio: 'ignore', timeout: 15_000 })
    return true
  } catch {
    return false
  }
}

/** Digest recorded as part of the evidence. Falls back to the image reference. */
function imageDigest(image: string): string {
  if (image.includes('@sha256:')) return image.slice(image.indexOf('@') + 1)
  try {
    const out = execFileSync(
      'docker',
      ['image', 'inspect', '--format', '{{join .RepoDigests ","}}', image],
      {
        encoding: 'utf8',
        timeout: 15_000,
      },
    )
    return out.trim() || image
  } catch {
    return image
  }
}

/** Driver of a docker network, or undefined when it does not exist. */
export function networkDriver(name: string): string | undefined {
  try {
    return execFileSync('docker', ['network', 'inspect', '--format', '{{.Driver}}', name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15_000,
    }).trim()
  } catch {
    return undefined
  }
}

/** Names and aliases of the containers attached to a docker network. */
export function networkMembers(name: string): string[] {
  try {
    const run = (args: string[]) =>
      execFileSync('docker', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 20_000,
      })
    const ids = run([
      'network',
      'inspect',
      '--format',
      '{{range $id, $c := .Containers}}{{$id}} {{end}}',
      name,
    ])
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    if (!ids.length) return []
    const template = `{{.Name}} {{range $k, $v := .NetworkSettings.Networks}}{{if eq $k "${name}"}}{{range $v.Aliases}}{{.}} {{end}}{{end}}{{end}}`
    return run(['inspect', '--format', template, ...ids])
      .split(/\s+/)
      .map((item) => item.replace(/^\//, ''))
      .filter(Boolean)
  } catch {
    return []
  }
}

/** Build the docker run arguments. Pure so tests can check the isolation flags. */
export function dockerArgs(plan: ToolPlan, name: string): string[] {
  const args = [
    'run',
    '--rm',
    '--name',
    name,
    '--cap-drop',
    'ALL',
    '--pull',
    'never',
    '--security-opt',
    'no-new-privileges',
    '--memory',
    plan.memory ?? '2g',
    '--cpus',
    '2',
    '--pids-limit',
    '512',
  ]
  if (plan.network) args.push('--network', plan.network)
  if (plan.hostGateway) args.push('--add-host', 'host.docker.internal:host-gateway')
  for (const mount of plan.mounts) {
    if (mount.host.includes(','))
      throw new Error('Caminho com vírgula não é aceito pelo Docker: ' + mount.host)
    args.push(
      '--mount',
      `type=bind,source=${mount.host},target=${mount.container}${mount.readonly ? ',readonly' : ''}`,
    )
  }
  if (plan.cacheVolume)
    args.push(
      '--mount',
      `type=volume,source=${plan.cacheVolume.name},target=${plan.cacheVolume.target}`,
    )
  for (const [key, value] of Object.entries(plan.env ?? {})) args.push('-e', `${key}=${value}`)
  return [...args, plan.image, ...plan.args]
}

function stopContainer(name: string) {
  try {
    execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore', timeout: 30_000 })
  } catch {
    return // The container already exited; nothing is left to remove.
  }
}

/** Run one planned container with a hard timeout. The container is always removed afterwards. */
export function runContainer(plan: ToolPlan): Promise<ContainerResult> {
  const name = `qa-sec-${plan.tool}-${randomBytes(3).toString('hex')}`
  for (const mount of plan.mounts.filter((item) => !item.readonly)) {
    mkdirSync(mount.host, { recursive: true })
    // Tool images run as arbitrary uids, so the shared output folder must be writable by all of
    // them. It holds only synthetic evidence under the QA workspace, never the project under test.
    if (basename(mount.host) === 'ferramentas') chmodSync(mount.host, 0o777)
  }
  const args = dockerArgs(plan, name)
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      stopContainer(name)
    }, plan.timeoutS * 1000)
    child.stdout.on(
      'data',
      (chunk: Buffer) => (stdout = (stdout + chunk.toString()).slice(-MAX_CAPTURE)),
    )
    child.stderr.on(
      'data',
      (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-MAX_CAPTURE)),
    )
    const finish = (exitCode: number | null, extra = '') => {
      clearTimeout(timer)
      stopContainer(name)
      resolve({
        exitCode,
        durationMs: Date.now() - started,
        timedOut,
        command: 'docker ' + args.join(' '),
        digest: imageDigest(plan.image),
        stdout,
        stderr: stderr + extra,
      })
    }
    child.on('error', (error) => finish(null, error.message))
    child.on('close', (code) => finish(code))
  })
}
