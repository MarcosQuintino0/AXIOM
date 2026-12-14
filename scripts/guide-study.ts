import { join } from 'node:path'

import { prepareStudy } from './readability/prepare.js'
import { scoreStudy } from './readability/score.js'

const parent = join('artifacts', 'guide-study')
const [command, study, ...files] = process.argv.slice(2)
if (command === 'prepare' && study === undefined) {
  console.log(JSON.stringify(await prepareStudy(parent)))
} else if (command === 'score' && study) {
  const report = await scoreStudy(parent, study, files)
  console.log(JSON.stringify(report))
  if (report.entries.some(({ success }) => success === null)) process.exitCode = 1
} else {
  throw new Error('Usage: guide-study prepare | score <study-id> <answer.json> [other.json]')
}
