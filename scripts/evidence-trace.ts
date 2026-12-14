import { readEvidenceTrace } from '../src/modules/evidence-trace/index.js'

const [command, root, finding, ...extra] = process.argv.slice(2)
if (!root || !['replay', 'check'].includes(command ?? '') || extra.length) {
  console.error('Usage: evidence-trace <replay|check> <qa-root> [F1]')
  process.exitCode = 2
} else {
  try {
    const trace = readEvidenceTrace(root, finding)
    console.log(JSON.stringify(trace, null, 2))
    if (command === 'check' && trace.firstGap) process.exitCode = 1
  } catch {
    console.error(
      'Cannot read evidence. Check the local lab authorization, session identity, files, lock and finding ID.',
    )
    process.exitCode = 2
  }
}
