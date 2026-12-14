import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readContracts } from './documentation/contracts.js'
import { verifyExamples } from './documentation/examples.js'
import { checkPages } from './documentation/markdown.js'
import { reference, referencePath, verifyReference } from './documentation/reference.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--write'))
  throw new Error('Usage: check-documentation [--write]')
const contracts = readContracts(root)
const expected = reference(contracts)
const examples = verifyExamples(root, contracts)
if (args[0] === '--write') writeFileSync(join(root, referencePath), expected)
verifyReference(root, expected)
const result = checkPages(root, contracts)
for (const issue of result.issues) console.error(issue)
if (result.issues.length) process.exitCode = 1
else
  console.log('Documentation verified.', {
    commands: contracts.commands.size,
    examples,
    pages: result.pages,
    links: result.links,
  })
