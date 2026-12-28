import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import type { InvestigationWorkspace } from './investigation-workspace.js'

const execute = promisify(execFile)
/** Checkout that supplies the engine. It is private to the operator, never to the agent. */
export const repository = fileURLToPath(new URL('../../', import.meta.url))
const cli = join(repository, 'src', 'cli.ts')
const commandTimeoutMs = 120_000
const maxOutputBytes = 32 * 1024 * 1024

// Only what Node and the installed browser need. Credentials and QA settings stay behind.
const inherited = new Set([
  'appdata',
  'comspec',
  'home',
  'lang',
  'ld_library_path',
  'localappdata',
  'path',
  'pathext',
  'playwright_browsers_path',
  'programdata',
  'programfiles',
  'programfiles(x86)',
  'systemdrive',
  'systemroot',
  'temp',
  'tmp',
  'tmpdir',
  'userprofile',
  'windir',
  'xdg_cache_home',
])

/** Build the settings of one session without reading or changing them in this process. */
export function engineEnvironment(
  registry: string,
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const kept = Object.entries(source).filter(([name]) => inherited.has(name.toLowerCase()))
  return {
    ...Object.fromEntries(kept),
    QA_PRODUCT_REGISTRY: registry,
    QA_KNOWLEDGE_USAGE: '1',
  }
}

/**
 * Run the AXIOM CLI of this checkout for one session, each command in its own process. A refused
 * command throws. The message is safe to show, and `cause` keeps the details for the operator.
 */
export function openEngine({ root, registry, record }: InvestigationWorkspace) {
  const env = engineEnvironment(registry)
  async function text(command: string, ...args: string[]) {
    const started = performance.now()
    let status = 'refused'
    try {
      const { stdout } = await execute(
        process.execPath,
        ['--import', 'tsx', cli, '--root', root, command, ...args],
        {
          cwd: repository,
          env,
          encoding: 'utf8',
          maxBuffer: maxOutputBytes,
          timeout: commandTimeoutMs,
          windowsHide: true,
        },
      )
      status = 'completed'
      return stdout.trim()
    } catch (error) {
      throw new Error('AXIOM refused the command ' + command, { cause: error })
    } finally {
      record('command', { command, status, durationMs: Math.round(performance.now() - started) })
    }
  }
  return {
    text,
    async json(command: string, ...args: string[]): Promise<unknown> {
      const value: unknown = JSON.parse(await text(command, ...args))
      return value
    },
  }
}

export type InvestigationEngine = ReturnType<typeof openEngine>
