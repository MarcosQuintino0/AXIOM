import { realpathSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'

import { main } from '../../src/cli.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import type { InvestigationEngine } from './investigation-engine.js'
import { checkLease } from './speed-report.js'
import { followRoute } from './speed-route.js'

/** Answer as the CLI does, with the same JSON conversion but without a process per command. */
function engineInProcess(root: string): InvestigationEngine {
  async function text(command: string, ...args: string[]) {
    const result = await main<unknown>(root, [command, ...args])
    return (typeof result === 'string' ? result : JSON.stringify(result)).trim()
  }
  return {
    text,
    async json(command, ...args) {
      const value: unknown = JSON.parse(await text(command, ...args))
      return value
    },
  }
}

// One prepared session and one fixed route. This process accepts no other command.
const [folder, ...others] = process.argv.slice(2)
requireThat(folder && isAbsolute(folder) && !others.length, 'Expected one session folder')
requireThat(
  process.env.QA_PRODUCT_REGISTRY === join(folder, 'registry.json'),
  'Expected the registry of this session',
)
checkLease(process.env)
requireThat(
  realpathSync(folder) === folder && /^pair-(?:[0-9]|10)-B$/.test(basename(folder)),
  'Expected a synthetic session',
)
const root = join(folder, 'workspace')
console.log(JSON.stringify(await followRoute(engineInProcess(root), root)))
