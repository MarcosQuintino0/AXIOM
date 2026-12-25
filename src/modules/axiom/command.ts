import { execFile } from 'node:child_process'

export interface CommandResult {
  code: number
  stdout: Buffer
  stderr: string
}
interface CommandOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  signal?: AbortSignal
}
/** Runs one program with a fixed argument list. */
export type Command = (
  file: string,
  args: readonly string[],
  options?: CommandOptions,
) => Promise<CommandResult>

/** No shell is involved, so arguments are never interpreted. A failure is a code, not a throw. */
export const run: Command = (file, args, options = {}) =>
  new Promise((resolve) => {
    const settings = {
      timeout: 20_000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      ...options,
      encoding: 'buffer' as const,
    }
    execFile(file, [...args], settings, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0
      resolve({ code, stdout, stderr: stderr.toString('utf8') || String(error?.code ?? '') })
    })
  })
