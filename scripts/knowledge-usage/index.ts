import { parseArgs } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { summarizeDecisions } from './decisions.js'
import { aggregateUsage } from './report.js'
import { runSession } from './session.js'

const usage = 'Expected session [--summary-only] or report --expected MISSIONS or decisions'

function write(value: object) {
  process.stdout.write(JSON.stringify(value) + '\n')
}

/** With summaryOnly, contexts and query errors are discarded and only the summary is written. */
async function session(input: AsyncIterable<string>, summaryOnly: boolean) {
  let complete = false
  for await (const reply of runSession(input)) {
    if (!summaryOnly || reply.type === 'summary') write(reply)
    if (reply.type === 'summary')
      complete = reply.outcome === 'finished' || reply.outcome === 'aborted'
  }
  requireThat(complete, 'Mission did not start or did not finish')
}

/** Read only an anonymous, bounded trial. Never echo parser errors containing the input. */
async function readTrial(input: AsyncIterable<string>) {
  let raw = ''
  for await (const part of input) {
    raw += part
    requireThat(raw.length <= 4_000_000, 'Trial exceeds the size limit')
  }
  try {
    const trial: unknown = JSON.parse(raw)
    return summarizeDecisions(trial)
  } catch {
    throw new Error('Invalid anonymous decision trial')
  }
}

async function main([action, ...args]: string[]) {
  const input = process.stdin.setEncoding('utf8')
  if (action === 'decisions') {
    requireThat(!args.length, usage)
    write(await readTrial(input))
    return
  }
  if (action === 'session') {
    const options = { 'summary-only': { type: 'boolean', default: false } } as const
    await session(input, parseArgs({ args, options }).values['summary-only'])
    return
  }
  requireThat(action === 'report', usage)
  const { values } = parseArgs({ args, options: { expected: { type: 'string' } } })
  requireThat(values.expected && /^\d+$/.test(values.expected), usage)
  write(await aggregateUsage(input, Number(values.expected)))
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Unable to observe knowledge usage')
  process.exitCode = 1
}
