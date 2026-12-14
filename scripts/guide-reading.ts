import { resolve } from 'node:path'

import { prepare } from './guide-reading/prepare.js'
import { score } from './guide-reading/score.js'

const [command, root, id, input, execution, ...extra] = process.argv.slice(2)
if (root && id && input && !extra.length && command === 'prepare' && execution === undefined) {
  console.log(JSON.stringify(prepare(resolve(root), id, input)))
} else if (root && id && input && !extra.length && command === 'score') {
  console.log(JSON.stringify(score(resolve(root), id, input, execution)))
} else {
  throw new Error(
    'Usage: prepare QA_ROOT FINDING REFERENCE.json | score QA_ROOT STUDY ANSWER.json [EXECUTION.json]',
  )
}
