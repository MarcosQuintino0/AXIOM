import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { exportFeatures } from './observatory/features/output.js'
import { missionFolder, writeMissionPanel } from './observatory/missions/cli.js'
import { buildObservatory } from './observatory/report.js'
import { renderObservatory } from './observatory/view/index.js'

console.log(exportFeatures(process.cwd()))
const report = buildObservatory(process.cwd())
const output = join(process.cwd(), 'artifacts', 'observatory')
mkdirSync(output, { recursive: true })
writeFileSync(join(output, 'index.html'), renderObservatory(report))
writeFileSync(join(output, 'data.json'), JSON.stringify(report, null, 2) + '\n')
console.log(report.skills.length + ' skill profiles: ' + join(output, 'index.html'))
// Mission measurements are a separate panel and only exist when private records were imported.
if (existsSync(missionFolder(process.cwd())))
  console.log('Mission panel: ' + writeMissionPanel(process.cwd()))
