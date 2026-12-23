/** Write the synthetic input to a new directory: `node --import tsx generate.ts DIRECTORY`. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { syntheticBenchmark } from './synthetic.js'

const [target] = process.argv.slice(2)
if (!target) throw new Error('Expected the directory that receives the synthetic input')

const { request, files } = syntheticBenchmark()
for (const [path, content] of Object.entries({ ...files, 'pedido.json': request })) {
  const file = join(resolve(target), path)
  mkdirSync(dirname(file), { recursive: true })
  // Never replace a file: the directory may already hold real measurements.
  writeFileSync(file, JSON.stringify(content, null, 2) + '\n', { flag: 'wx' })
}
