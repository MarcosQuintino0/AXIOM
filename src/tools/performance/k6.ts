import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import type { Rodada } from '../../contracts/performance.js'
import { isRecord } from '../../contracts/record.js'
import { dockerArgs } from '../security/docker.js'
import { maskedLog } from './server.js'

/** k6 exits with this code when a threshold fails; the measurement itself is still valid. */
const THRESHOLD_EXIT = 99

export type K6Metrics = Omit<Rodada, 'id' | 'versao' | 'inicio' | 'log' | 'resumo'>

export interface K6Input {
  image: string
  /** Folder of the k6 project, mounted read-only. */
  scripts: string
  /** Test file relative to the project folder. */
  test: string
  output: string
  /** Whole requests per second k6 may send, whatever the scripts ask. */
  rps: number
  address: string
  env: Record<string, string>
  secretNames: readonly string[]
  secrets: readonly string[]
  timeoutMs: number
}

export interface K6Run {
  metrics: K6Metrics
  exitCode: number
  logFile: string
  summaryFile: string
}

/**
 * On Linux the container shares the network of the machine, the only way to reach a backend that
 * listens just on 127.0.0.1. Docker Desktop, on any system, runs in a virtual machine and reaches
 * it through a special name instead.
 */
export const sharesNetwork = (engine: string, platform: string = process.platform): boolean =>
  platform === 'linux' && engine !== '' && !engine.includes('Docker Desktop')

/** Name of the system the Docker engine runs on; empty when it does not answer. */
function dockerEngine(): string {
  try {
    const args = ['info', '--format', '{{.OperatingSystem}}']
    return execFileSync('docker', args, { encoding: 'utf8', timeout: 30_000 }).trim()
  } catch {
    return ''
  }
}

/** At the rates a mission allows k6 stays far below this. */
const K6_MEMORY = '1g'

/** Address of the backend as seen from inside the k6 container. */
export function containerAddress(address: string, shared = false): string {
  if (shared) return new URL(address).toString().replace(/\/$/, '')
  const url = new URL(address)
  if (/^(localhost|.*\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname))
    url.hostname = 'host.docker.internal'
  return url.toString().replace(/\/$/, '')
}

const required = [
  'respostas',
  'requisicoes_por_segundo',
  'erros_percentual',
  'descartadas',
  'mediana_ms',
  'p95_ms',
  'p99_ms',
  'maximo_ms',
] as const

/** Validate the summary written by the k6 project. A missing metric is an error, never zero. */
export function parseSummary(value: unknown): K6Metrics {
  const data = isRecord(value) ? value : {}
  if (data.formato !== 'k6-resumo-v1' || data.cenario !== 'medicao')
    throw new Error('Resumo do k6 não está no formato k6-resumo-v1 do cenário de medição')
  const valid = (item: unknown) => typeof item === 'number' && Number.isFinite(item) && item >= 0
  const missing: string[] = required.filter((name) => !valid(data[name]))
  const checks = data.conferencias_percentual
  if (checks !== null && !valid(checks)) missing.push('conferencias_percentual')
  if (missing.length) throw new Error('Métricas ausentes no resumo do k6: ' + missing.join(', '))
  if (data.respostas === 0) throw new Error('O k6 não recebeu nenhuma resposta na medição')
  const entries = [...required, 'conferencias_percentual'].map((name) => [name, data[name]])
  // type rationale: every metric was validated above as a number, or as null where the type allows it.
  return Object.fromEntries(entries) as K6Metrics
}

/** Test path inside the container. It can never leave the project folder. */
export function testPath(scripts: string, test: string): string {
  const file = resolve(scripts, test)
  const path = relative(scripts, file)
  if (!path || path.startsWith('..') || isAbsolute(path) || !/\.(ts|js|mjs)$/.test(path))
    throw new Error('--teste precisa ser um arquivo .ts ou .js dentro da pasta_k6: ' + test)
  return path.replaceAll('\\', '/')
}

/** IPv4 networks of this machine and of private use, where the backend of a mission can be. */
const PRIVATE_V4 = ['10.0.0.0/8', '127.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']

const rangeOf = (network: string) => {
  const [address = '', bits] = network.split('/')
  const start = address.split('.').reduce((total, part) => total * 256 + Number(part), 0)
  return { start, end: start + 2 ** (32 - Number(bits)) - 1 }
}

/** Every IPv4 block outside the private ones: split until a block is wholly in or out. */
function publicBlocks(start: number, bits: number): string[] {
  const end = start + 2 ** (32 - bits) - 1
  const allowed = PRIVATE_V4.map(rangeOf)
  if (allowed.some((range) => start >= range.start && end <= range.end)) return []
  if (!allowed.some((range) => start <= range.end && end >= range.start)) {
    const address = [24, 16, 8, 0].map((shift) => Math.floor(start / 2 ** shift) % 256)
    return [`${address.join('.')}/${bits}`]
  }
  const half = 2 ** (31 - bits)
  return [...publicBlocks(start, bits + 1), ...publicBlocks(start + half, bits + 1)]
}

/** Destinations k6 may never call: public IPv4, global IPv6 and the NAT64 prefix. */
export const BLOCKED_RANGES: readonly string[] = [...publicBlocks(0, 0), '2000::/3', '64:ff9b::/96']

/** Docker arguments. Secrets are passed by name only, so their values never reach the command. */
export function k6Args(input: K6Input, name: string, shared = false): string[] {
  const args = dockerArgs(
    {
      tool: 'k6',
      image: input.image,
      // Command line options win over the script and the environment.
      args: [
        'run',
        '--no-usage-report',
        '--rps',
        String(input.rps),
        ...BLOCKED_RANGES.flatMap((range) => ['--blacklist-ip', range]),
        '/k6/' + testPath(input.scripts, input.test),
      ],
      mounts: [
        { host: input.scripts, container: '/k6', readonly: true },
        { host: input.output, container: '/saida', readonly: false },
      ],
      output: 'resumo.json',
      timeoutS: input.timeoutMs / 1000,
      ...(shared ? { network: 'host' } : { hostGateway: true }),
      memory: K6_MEMORY,
      env: {
        ...input.env,
        ENDERECO_API: containerAddress(input.address, shared),
        ARQUIVO_RESUMO: '/saida/resumo.json',
      },
    },
    name,
  )
  args.splice(args.indexOf(input.image), 0, ...input.secretNames.flatMap((n) => ['-e', n]))
  return args
}

function removeContainer(name: string): void {
  try {
    execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore', timeout: 30_000 })
  } catch {
    return // Already gone.
  }
}

function execute(input: K6Input, logFile: string): Promise<number | null> {
  const name = 'qa-perf-k6-' + randomBytes(4).toString('hex')
  const log = maskedLog(logFile, input.secrets)
  const cleanup = () => removeContainer(name)
  const args = k6Args(input, name, sharesNetwork(dockerEngine()))
  process.once('exit', cleanup)
  return new Promise((done, fail) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(cleanup, input.timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => log.write(chunk))
    child.stderr.on('data', (chunk: Buffer) => log.write(chunk))
    const finish = () => {
      clearTimeout(timer)
      process.removeListener('exit', cleanup)
    }
    child.on('error', (error) => {
      finish()
      void log.end().then(() => fail(error))
    })
    child.on('close', (code) => {
      finish()
      void log.end().then(() => done(code))
    })
  })
}

/** Run one test in the k6 container and read the summary that the project writes. */
export async function runK6(input: K6Input): Promise<K6Run> {
  testPath(input.scripts, input.test)
  if (!existsSync(resolve(input.scripts, input.test)))
    throw new Error('Teste não encontrado na pasta_k6: ' + input.test)
  mkdirSync(input.output, { recursive: true })
  // The image runs as its own user; this folder only receives the synthetic summary.
  chmodSync(input.output, 0o777)
  const summaryFile = join(input.output, 'resumo.json')
  const logFile = join(input.output, 'k6.log')
  rmSync(summaryFile, { force: true })
  const exitCode = await execute(input, logFile)
  if (exitCode !== 0 && exitCode !== THRESHOLD_EXIT)
    throw new Error(`O k6 falhou (código ${exitCode}). Veja ${logFile}`)
  if (!existsSync(summaryFile))
    throw new Error('O projeto k6 não gravou o resumo (ARQUIVO_RESUMO). Veja ' + logFile)
  const data: unknown = JSON.parse(readFileSync(summaryFile, 'utf8'))
  return { metrics: parseSummary(data), exitCode, logFile, summaryFile }
}

/** Image digest and k6 version, recorded as part of the environment. */
export function k6Image(image: string): string {
  const run = (args: string[]) => {
    try {
      return execFileSync('docker', args, { encoding: 'utf8', timeout: 60_000 }).trim()
    } catch {
      return 'não identificado'
    }
  }
  const version = run(['run', '--rm', '--pull', 'never', '--entrypoint', 'k6', image, 'version'])
  const digest = run(['image', 'inspect', '--format', '{{join .RepoDigests ","}}', image])
  return `${version} (${digest})`
}
