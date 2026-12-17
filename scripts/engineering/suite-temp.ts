import { lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { requireThat as check } from '../../src/core/shared/assertions.js'

const keys = ['TMPDIR', 'TMP', 'TEMP']
let active = false

/** Scope temporary files to the launcher. Node 24.11 inherits its environment for test workers. */
export async function withSuiteTemp<T>(execute: () => Promise<T>): Promise<T> {
  check(!active, 'Another suite is using this process')
  const parent = realpathSync(tmpdir())
  const folder = mkdtempSync(join(parent, 'qa-s-'))
  const identity = lstatSync(folder, { bigint: true })
  const prior = keys.map((name) => ({ name, value: process.env[name] }))
  active = true
  try {
    for (const key of keys) process.env[key] = folder
    return await execute()
  } finally {
    for (const { name, value } of prior) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    active = false
    const current = lstatSync(folder, { bigint: true })
    check(
      current.isDirectory() &&
        !current.isSymbolicLink() &&
        dirname(realpathSync(folder)) === parent &&
        current.dev === identity.dev &&
        current.ino === identity.ino,
      'Suite temporary directory was replaced',
    )
    rmSync(folder, { recursive: true, maxRetries: 4 })
  }
}
