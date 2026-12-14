import { join } from 'node:path'

import { policy } from '../core/policy.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import { automate } from './lifecycle/automation.js'
import { confirmed } from './lifecycle/evidence.js'
import { checkDirectory, latestReceipt, openBug, readBug, writeBug } from './lifecycle/records.js'
import { retest } from './lifecycle/retest.js'

export { testSource } from './lifecycle/automation.js'
export { comparisonSource } from './lifecycle/evidence.js'
export { latestReceipt, verifiedRetest } from './lifecycle/records.js'

/** Validate the current review and dispatch the local bug, retest or automation command. */
export async function lifecycle(
  ctx: RunContext,
  command: string,
  finding: string,
  input: unknown = {},
) {
  policy(ctx.mission)
  check(isRecord(input), 'A entrada deve ser um objeto JSON')
  const data = confirmed(ctx, finding)
  const dir = join(ctx.dir, 'bugs', finding)
  checkDirectory(join(ctx.dir, 'bugs'))
  checkDirectory(dir)
  const bug = readBug(dir)
  check(
    !bug || (bug.finding === finding && bug.reportHash === ctx.state.reportHash),
    'Chamado local pertence a outra revisão do relatório',
  )
  if (command === 'bug') {
    const record = bug ?? openBug(dir, finding, data)
    if (bug) writeBug(dir, bug)
    return { ...record, json: join(dir, 'bug.json'), markdown: join(dir, 'bug.md') }
  }
  check(bug, `Gere o chamado com bug ${finding}`)
  check(command === 'retest' || command === 'automate', 'Comando do ciclo desconhecido')
  if (!Object.keys(input).length) return latestReceipt(dir, bug, command)
  return command === 'retest'
    ? retest(ctx, dir, bug, data, input)
    : automate(ctx, dir, bug, data, input)
}
