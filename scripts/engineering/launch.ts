import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { feedback } from './feedback.js'
import { withSuiteTemp } from './suite-temp.js'

/** Keep the native serial command available. The CI may select the complete audited runner only. */
export async function runSuite(
  args: string[],
  workers: string | undefined,
  serial: (flags: string[]) => void = (flags: string[]) =>
    execFileSync(process.execPath, ['--import', 'tsx', ...flags], { stdio: 'inherit' }),
  parallel: (args: string[]) => Promise<unknown> = feedback,
) {
  check(
    args.length === 2 && args[0] === '--test' && args[1] === 'tests/**/*.test.ts',
    'Expected the full suite',
  )
  if (workers === undefined || workers === '1') {
    await withSuiteTemp(async () =>
      serial(['--test', '--test-concurrency=1', 'tests/**/*.test.ts']),
    )
    return
  }
  check(workers === '2', 'Unsupported test concurrency')
  const result = await parallel(['arm', '2'])
  console.log(JSON.stringify(result))
  check(
    isRecord(result) &&
      result.passed === true &&
      typeof result.tests === 'number' &&
      result.tests > 0,
    'Incomplete or failed test run',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runSuite(process.argv.slice(2), process.env.QA_SUITE_WORKERS)
}
