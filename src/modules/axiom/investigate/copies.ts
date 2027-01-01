/*
 * Disposable copies of the product. The original is only read: each copy borrows its objects and
 * has no remote, so nothing that happens in the room can reach it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'

import { run } from '../command.js'

/** Git without the settings, hooks and filters of the person, and without optional writes. */
const quiet = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_NO_LAZY_FETCH: '1',
  GIT_TERMINAL_PROMPT: '0',
}

/** One Git command as it ended. Names with accents come as they are. */
export function gitResult(folder: string, ...args: string[]) {
  const inherited = Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name))
  const env = { ...Object.fromEntries(inherited), ...quiet }
  const settings = { env, timeout: 0, maxBuffer: 256 * 1024 * 1024 }
  return run('git', ['-C', folder, '-c', 'core.quotePath=false', ...args], settings)
}
/** Output of one Git command, exactly as it was written. */
export async function gitText(folder: string, ...args: string[]) {
  const result = await gitResult(folder, ...args)
  if (result.code !== 0)
    throw new Error(`git ${args[0]} não funcionou: ${result.stderr.trim().slice(0, 300)}`)
  return result.stdout.toString('utf8')
}
/** Output of one Git command, without the spaces around it. */
export const git = async (folder: string, ...args: string[]) =>
  (await gitText(folder, ...args)).trim()

/** Name of the folder of each repository. Two owners may have repositories with the same name. */
export function folderName(name: string, all: readonly string[]) {
  const short = (it: string) => it.split('/').at(-1)!
  const alone = all.filter((it) => short(it) === short(name)).length < 2
  return alone ? short(name) : name.replaceAll('/', '-')
}

/** Whether the second path is the first one or is inside it. */
export function contains(parent: string, child: string) {
  const path = relative(parent, child)
  return path === '' || (!isAbsolute(path) && path.split(sep)[0] !== '..')
}

const names = [
  '+refs/heads/*:refs/heads/*',
  '+refs/remotes/*:refs/remotes/*',
  '+refs/tags/*:refs/tags/*',
]

/** One copy with the whole history, opened at a commit. */
export async function copyRepository(original: string, folder: string, commit = 'HEAD') {
  const id = await git(original, 'rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`)
  const objects = await git(
    original,
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'objects',
  )
  mkdirSync(folder, { recursive: true })
  await git(folder, 'init', '-q', '--template=', '-b', 'axiom-sala')
  for (const [name, value] of [
    ['core.autocrlf', 'false'],
    ['core.longpaths', 'true'],
    ['core.logAllRefUpdates', 'false'],
    ['gc.auto', '0'],
  ])
    await git(folder, 'config', name!, value!)
  // Borrowed objects make the copy immediate, even in a repository with many years.
  const info = join(folder, '.git', 'objects', 'info')
  mkdirSync(info, { recursive: true })
  writeFileSync(join(info, 'alternates'), objects.replaceAll('\\', '/') + '\n')
  const options = ['-q', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules']
  await git(folder, 'fetch', ...options, original.replaceAll('\\', '/'), ...names)
  await git(folder, 'checkout', '-q', '--detach', id)
  return id
}

/** What an investigation can never change in the original: references, commit and open work. */
export async function fingerprint(original: string) {
  const state = await Promise.all([
    git(original, 'for-each-ref'),
    git(original, 'rev-parse', 'HEAD'),
    git(original, 'config', '--local', '--list'),
    git(original, '-c', 'core.fsmonitor=false', 'status', '--porcelain'),
  ])
  return state.join('\0')
}

/** Text of a file, or empty when it does not exist or is not text. */
export function readText(path: string) {
  try {
    const data = readFileSync(path)
    return data.includes(0) ? '' : data.toString('utf8')
  } catch {
    return ''
  }
}

/** Remove one folder. Windows refuses while a program that used it is still closing, so it insists. */
export const remove = (path: string) =>
  rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

/** Remove the disposable folders. The opinion, the tests, the pictures and the session stay. */
export async function clean(output: string) {
  await Promise.all(['sala', 'bancada'].map((name) => remove(join(output, name))))
}
