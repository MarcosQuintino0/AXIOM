import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ComparacaoConjunta } from '../../../contracts/screen-joint.js'
import { COMPARE_DEPS, type CompareDeps } from '../screen/compare/index.js'
import type { LoadedScreenMission } from '../shared/screen-mission.js'
import { assemble, resultFile, writeResult } from './assemble.js'
import { describeJoint } from './describe.js'
import { measureJoint } from './measure.js'
import { JOINT_FOLDER, type JointRequest, prepareJoint, saveChanges } from './prepare.js'
import { openRun, save } from './session.js'

export { JOINT_FOLDER, type JointRequest } from './prepare.js'

export interface JointResult {
  comparison: ComparacaoConjunta
  text: string
}

/**
 * Measure the original, the API change alone, the screen change alone and both together, in
 * interleaved blocks. The only total told is the original against both.
 */
export async function compareJoint(
  loaded: LoadedScreenMission,
  request: JointRequest,
  deps: CompareDeps = COMPARE_DEPS,
): Promise<JointResult> {
  const plan = prepareJoint(loaded, request)
  mkdirSync(join(loaded.dir, JOINT_FOLDER), { recursive: true })
  const run = openRun(loaded, plan, deps)
  plan.prepared.warnings.forEach((warning) => deps.progress?.('atenção: ' + warning))
  const changes = saveChanges(loaded, plan)
  writeFileSync(
    join(plan.prepared.folder, 'roteiro.json'),
    JSON.stringify(plan.prepared.script, null, 2),
  )
  save(run)
  if (!run.state.completo) {
    await measureJoint(run, () => writeResult(run, assemble(run, changes)))
    run.state.completo = true
    save(run)
  }
  const comparison = assemble(run, changes)
  writeResult(run, comparison)
  return { comparison, text: describeJoint(comparison, resultFile(run)) }
}
