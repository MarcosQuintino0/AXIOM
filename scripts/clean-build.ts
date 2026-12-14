import { lstatSync, rmSync } from 'node:fs'

// Only remove this checkout's generated output. Never follow a linked output directory.
const output = new URL('../dist/', import.meta.url)
const entry = lstatSync(new URL('../dist', import.meta.url), { throwIfNoEntry: false })
if (entry) {
  if (!entry.isDirectory() || entry.isSymbolicLink())
    throw new Error('Expected a local dist directory')
  rmSync(output, { recursive: true, maxRetries: 3 })
}
