import { fileURLToPath } from 'node:url'

import { checkArchitecture } from './architecture.js'
import { capabilityGate } from './engineering/capabilities.js'

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--write'))
  throw new Error('Usage: check-architecture [--write]')
const root = fileURLToPath(new URL('../', import.meta.url))
const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url))
const capabilities = capabilityGate(root, args[0] === '--write')
const issues = [...checkArchitecture(sourceRoot), ...capabilities.issues]
for (const { code, file, line, message } of issues) {
  console.error(`src/${file}:${line} [${code}] ${message}`)
}
if (issues.length > 0) {
  process.exitCode = 1
} else {
  console.log(
    'Source architecture verified. Capabilities: ' + capabilities.entries.length + ' declared.',
  )
}
