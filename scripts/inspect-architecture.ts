import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { capabilityGate, renderIndex } from './engineering/capabilities.js'
import { collectMap } from './engineering/map.js'
import { renderMap } from './engineering/render.js'

const map = collectMap(process.cwd())
const capabilities = capabilityGate(process.cwd())
map.issues.push(...capabilities.issues)
const out = join(process.cwd(), 'artifacts', 'engineering')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'architecture.json'), JSON.stringify(map, null, 2) + '\n')
writeFileSync(join(out, 'capabilities.json'), renderIndex(capabilities.entries))
writeFileSync(join(out, 'architecture.html'), renderMap(map))
console.log(join(out, 'architecture.html'))
for (const warning of map.warnings ?? []) console.warn(warning)
for (const warning of map.advisories ?? [])
  console.warn(warning.file + ':' + warning.line + ' [' + warning.code + '] ' + warning.message)
console.log(
  'Architecture: ' +
    map.nodes.length +
    ' files, ' +
    capabilities.entries.length +
    ' capabilities, ' +
    map.issues.length +
    ' blockers, ' +
    (map.advisories?.length ?? 0) +
    ' review signals.',
)
if (map.issues.length) process.exitCode = 1
