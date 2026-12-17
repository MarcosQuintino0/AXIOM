import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { observeCleanup } from '../../src/modules/automation/api/data/index.js'
import { reopenSqliteExample } from './example.js'

const [, , directory, reservation] = process.argv
if (!directory || !reservation)
  throw new Error('SQLite observer requires an example and reservation')
const example = await reopenSqliteExample(directory)
const receipt = await observeCleanup(example, reservation, example.observer)
const completed = receipt.state === 'clean' || receipt.state === 'recovered'
if (!completed || !receipt.observation) {
  const diagnostics = await example.diagnostics(reservation).catch(() => [])
  console.error(JSON.stringify({ receipt, diagnostics }))
  throw new Error('SQLite observer did not close the example: ' + receipt.reason)
}
if (!/^evidence\/observation-[a-f\d-]{36}\.json$/.test(receipt.observation))
  throw new Error('SQLite observer produced an invalid evidence reference')
const observation: unknown = JSON.parse(
  await readFile(join(example.directory, receipt.observation), 'utf8'),
)
console.log(JSON.stringify({ receipt, observation }, null, 2))
