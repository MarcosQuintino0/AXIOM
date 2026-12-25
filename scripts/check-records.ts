import { fileURLToPath } from 'node:url'

import { checkRecords, gatherChanges } from './records.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--reunir'))
  throw new Error('Usage: check-records [--reunir]')
const count = checkRecords(root)
if (args[0] === '--reunir') console.log('Changes moved to CHANGELOG.md:', gatherChanges(root))
else console.log('Records verified. Pending changes:', count)
