import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { collectMap } from './engineering/map.js'
import { renderMap } from './engineering/render.js'

const map = collectMap(process.cwd())
const out = join(process.cwd(), 'artifacts', 'engineering')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'architecture.json'), JSON.stringify(map, null, 2) + '\n')
writeFileSync(join(out, 'architecture.html'), renderMap(map))
console.log(join(out, 'architecture.html'))
if (map.issues.length) process.exitCode = 1
