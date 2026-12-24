import { parseArgs } from 'node:util'

import { measure } from './measure.js'

const { values } = parseArgs({ options: { continuation: { type: 'boolean', default: false } } })
console.log(JSON.stringify(measure(values.continuation), null, 2))
