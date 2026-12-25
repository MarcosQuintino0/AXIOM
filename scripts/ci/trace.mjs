// Preloaded in every process of a complete run: records what each test file really uses.
// Lines are "test, kind, path": M loaded, L read or consulted (even when missing), D listed,
// R listed with its subfolders, X something the recorder cannot see (the path is the reason).
import childProcess from 'node:child_process'
import fs from 'node:fs'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import process from 'node:process'
import url from 'node:url'
import workers from 'node:worker_threads'

const { QA_TRACE_ROOT: root, QA_TRACE_FILE: output } = process.env
const own = relative(root ?? '.', resolve(process.argv[1] ?? '.')).replaceAll('\\', '/')
if (/^tests\/.+\.test\.ts$/.test(own)) process.env.QA_TRACE_TEST = own

const append = fs.appendFileSync
const list = fs.readdirSync
const stat = fs.statSync
const seen = new Set()
const ignored = /^(?:artifacts|coverage|\.git)(?:\/|$)|(?:^|\/)node_modules(?:\/|$)/

function write(kind, value) {
  const test = process.env.QA_TRACE_TEST
  if (!test) return
  const line = test + '\t' + kind + '\t' + value + '\n'
  if (seen.has(line)) return
  seen.add(line)
  append(output, line)
}

/** Repository path of a target, '.' for the root, or nothing when it is outside. */
function inside(target) {
  if (typeof target !== 'string' && !(target instanceof url.URL)) return
  let path
  try {
    path = String(target).startsWith('file:') ? url.fileURLToPath(target) : String(target)
  } catch {
    return
  }
  const local = relative(root, resolve(path)).replaceAll('\\', '/')
  if (local === '..' || local.startsWith('../') || isAbsolute(local)) return
  return local || '.'
}

/** Repository path worth recording. */
function tracked(target) {
  const local = inside(target)
  return local === undefined || ignored.test(local) ? undefined : local
}

function used(kind, target) {
  const local = tracked(target)
  if (local !== undefined) write(kind, local)
}

/** A copied folder depends on its file list and on the content of every file. */
function copied(source) {
  used('L', source)
  if (tracked(source) === undefined) return
  try {
    if (!stat(source).isDirectory()) return
    used('R', source)
    for (const name of list(source, { recursive: true })) used('L', join(String(source), name))
  } catch {
    // A missing source was already recorded above.
  }
}

/** A pattern lists the folder before its first wildcard, with subfolders when it goes deeper. */
function globbed(patterns, options) {
  const base = options?.cwd ?? '.'
  const cwd = base instanceof url.URL ? url.fileURLToPath(base) : String(base)
  for (const pattern of [patterns].flat()) {
    const parts = String(pattern).replaceAll('\\', '/').split('/')
    const wild = parts.findIndex((part) => /[*?[{]/.test(part))
    if (wild < 0) used('L', resolve(cwd, String(pattern)))
    else {
      const deep = wild < parts.length - 1 || parts[wild].includes('**')
      used(deep ? 'R' : 'D', resolve(cwd, parts.slice(0, wild).join('/') || '.'))
    }
  }
}

const read = ([target]) => used('L', target)
const observers = [
  [read, 'readFile createReadStream open openAsBlob stat lstat access exists realpath readlink'],
  [([target, options]) => used(options?.recursive ? 'R' : 'D', target), 'readdir opendir watch'],
  [([source]) => copied(source), 'copyFile cp'],
  [([patterns, options]) => globbed(patterns, options), 'glob'],
  [([target]) => tracked(target) !== undefined && write('X', 'link'), 'symlink link'],
]

function wrap(owner, name, observe) {
  const original = owner[name]
  if (typeof original !== 'function') return
  const wrapper = function (...args) {
    observe(args)
    return original.apply(this, args)
  }
  // Keeps members such as realpathSync.native and the promisified form of exists.
  for (const key of Reflect.ownKeys(original))
    if (!['length', 'name', 'prototype'].includes(key))
      Object.defineProperty(wrapper, key, Object.getOwnPropertyDescriptor(original, key))
  owner[name] = wrapper
  if (wrapper.native) wrap(wrapper, 'native', observe)
}

// A browser only opens what its test hands to it, and repository addresses are recorded.
const browsers =
  /^(?:chrome|chromium|headless_shell|chrome-headless-shell|msedge|firefox)(?:\.exe)?$/i

// Programs that may work inside the repository without depending on its files. tsx sends each
// source it already read to the esbuild service (repository code that imports esbuild is marked).
// Ending a process reads nothing, and these two Git commands only read the history.
function harmless(name, args) {
  if (/^esbuild(?:\.exe)?$/.test(name)) return args.some((arg) => arg.startsWith('--service'))
  if (/^taskkill(?:\.exe)?$/i.test(name)) return true
  return /^git(?:\.exe)?$/.test(name) && ['rev-parse', 'log'].includes(args[0])
}

/** Whether a command line, or its working folder, can reach files of the repository. */
function reaches(args, cwd, env) {
  const flag = args.indexOf('-C')
  const folder = flag >= 0 && args[flag + 1] ? args[flag + 1] : String(cwd ?? process.cwd())
  if (inside(folder) !== undefined) return true
  const text = [...args, env.GIT_DIR, env.GIT_WORK_TREE].join('\n').toLowerCase()
  const path = resolve(root).toLowerCase()
  return text.includes(path) || text.includes(path.replaceAll('\\', '/'))
}

/** Node is followed only when it loads this recorder and knows which test it serves. */
function follows(args, env) {
  if (args.includes('--permission')) return false
  const options = [...args, env.NODE_OPTIONS].join(' ')
  const informed = env.QA_TRACE_TEST && env.QA_TRACE_ROOT && env.QA_TRACE_FILE
  return Boolean(informed) && options.includes(import.meta.url)
}

function spawned(file, args, cwd, env) {
  const name = basename(String(file))
  if (/^node(?:\.exe)?$/i.test(name) || file === process.execPath) {
    if (!follows(args, env)) write('X', 'node')
  } else if (!browsers.test(name) && !harmless(name, args) && reaches(args, cwd, env))
    write('X', [name, ...args.slice(0, 3)].join(' ').replace(/\s+/g, ' '))
}

function watchProcesses() {
  const prototype = childProcess.ChildProcess.prototype
  const spawn = prototype.spawn
  prototype.spawn = function (options) {
    const env = Object.fromEntries(
      (options.envPairs ?? []).map((pair) => {
        const at = pair.indexOf('=')
        return [pair.slice(0, at), pair.slice(at + 1)]
      }),
    )
    spawned(options.file, (options.args ?? []).slice(1).map(String), options.cwd, env)
    return spawn.call(this, options)
  }
  const direct = ([file, args, options]) => {
    const [given, settings] = Array.isArray(args) ? [args, options] : [[], args]
    spawned(file, given.map(String), settings?.cwd, settings?.env ?? process.env)
  }
  wrap(childProcess, 'spawnSync', direct)
  wrap(childProcess, 'execFileSync', direct)
  wrap(childProcess, 'execSync', ([command, options]) =>
    spawned('shell', [String(command)], options?.cwd, options?.env ?? process.env),
  )
}

/** Code given as text runs without the preload, and so may a worker with its own settings. */
function watchWorkers() {
  const Original = workers.Worker
  workers.Worker = class extends Original {
    constructor(script, options) {
      const apart = options?.env && options.env !== workers.SHARE_ENV
      const text = options?.eval || String(script).startsWith('data:')
      // esbuild, which tsx calls for each source, only transforms what it receives.
      const service = new Error().stack.includes('startWorkerThreadService')
      if (!service && (text || apart || options?.execArgv)) write('X', 'worker')
      super(script, options)
    }
  }
}

// A process without permission to write cannot record; its parent already marked the test.
if (root && output && (process.permission?.has('fs.write', output) ?? true)) {
  for (const owner of [fs, fs.promises])
    for (const [observe, names] of observers)
      for (const name of names.split(' ')) {
        wrap(owner, name, observe)
        wrap(owner, name + 'Sync', observe)
      }
  // A page or a process may receive a repository file as an address.
  wrap(url, 'pathToFileURL', read)
  watchProcesses()
  watchWorkers()
  syncBuiltinESMExports()
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'esbuild' && tracked(context.parentURL) !== undefined) write('X', 'esbuild')
      return next(specifier, context)
    },
    load(address, context, next) {
      if (address.startsWith('file:')) used('M', address.split('?')[0])
      return next(address, context)
    },
  })
}
