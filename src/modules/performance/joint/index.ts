import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type {
  ComparacaoConjunta,
  ComparacaoConjuntaDependente,
} from '../../../contracts/screen-joint.js'
import { COMPARE_DEPS, type CompareDeps } from '../screen/compare/index.js'
import type { LoadedScreenMission } from '../shared/screen-mission.js'
import { assemble, dependentOf, resultFile, writeResult } from './assemble.js'
import { describeJoint } from './describe.js'
import { measureJoint } from './measure.js'
import { JOINT_FOLDER, type JointRequest, prepareJoint, saveChanges } from './prepare.js'
import { openRun, save } from './session.js'

export { type JointRequest } from './prepare.js'

export interface JointResult<T = ComparacaoConjunta> {
  comparison: T
  text: string
}

type Recorded = ComparacaoConjunta | ComparacaoConjuntaDependente

async function runJoint<T extends Recorded>(
  loaded: LoadedScreenMission,
  request: JointRequest,
  deps: CompareDeps,
): Promise<JointResult<T>> {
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
  const current = (): Recorded => {
    const result = assemble(run, changes)
    return plan.dependent ? dependentOf(result) : result
  }
  if (!run.state.completo) {
    await measureJoint(run, () => writeResult(run, current()))
    run.state.completo = true
    save(run)
  }
  // type rationale: T is the record type that matches `plan.dependent`, chosen by the two exported callers.
  const comparison = current() as T
  writeResult(run, comparison)
  return { comparison, text: describeJoint(comparison, resultFile(run)) }
}

/**
 * Measure the original, the API change alone, the screen change alone and both together, in
 * interleaved blocks. The only total told is the original against both.
 */
export const compareJoint = (
  loaded: LoadedScreenMission,
  request: Omit<JointRequest, 'telaDependeDaApi'>,
  deps: CompareDeps = COMPARE_DEPS,
) => runJoint<ComparacaoConjunta>(loaded, request, deps)

/** The same without the screen alone, for a change that calls a route the original API lacks. */
export const compareDependentJoint = (
  loaded: LoadedScreenMission,
  request: Omit<JointRequest, 'telaDependeDaApi'>,
  deps: CompareDeps = COMPARE_DEPS,
) => runJoint<ComparacaoConjuntaDependente>(loaded, { ...request, telaDependeDaApi: true }, deps)
