import { fileURLToPath } from 'node:url'

import { checkArchitecture } from './architecture.js'

const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url))
const issues = checkArchitecture(sourceRoot)
for (const { code, file, line, message } of issues) {
  console.error(`src/${file}:${line} [${code}] ${message}`)
}
if (issues.length > 0) {
  process.exitCode = 1
} else {
  console.log('Source architecture verified.')
}
