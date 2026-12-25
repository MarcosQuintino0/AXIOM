import { assertSafeToLoad } from './api/safety.js'
import {
  runScreen as runScreenWith,
  SCREEN_STEPS,
  type ScreenDeps,
  type ScreenRequest,
  type ScreenResult,
} from './screen/index.js'
import type { LoadedPerformanceMission } from './shared/mission.js'

export {
  compareVersions,
  DEFAULT_PAIRS,
  DEFAULT_STABILITY_ROUNDS,
  proveQuickly,
  UnstableEnvironment,
} from './api/compare.js'
export { describeDiagnosis, diagnoseRunning } from './api/diagnose.js'
export { buildMap, renderMap } from './api/map.js'
export { bindObservedFields } from './api/observed-fields.js'
export { parseProbeFile, type ProbeFile } from './api/requests.js'
export { callsLiteralRead, checkRequiredFields } from './api/required-field.js'
export { runRound } from './api/rounds.js'
export { assertSafeToLoad, loadProblems } from './api/safety.js'
export { createK6Skeleton } from './api/skeleton.js'
export { bridge } from './joint/bridge-text.js'
export { compareDependentJoint, compareJoint, type JointRequest } from './joint/index.js'
export {
  COMPARE_DEPS,
  type CompareRequest,
  compareScreens,
  rehearseScreens,
} from './screen/compare/index.js'
export { describeScreen } from './screen/index.js'
export { type MeasureRequest, measureScreen } from './screen/measure/index.js'
export { healthNotice } from './shared/health.js'
export {
  apiOutcome,
  jointOutcome,
  listHypotheses,
  type Outcome,
  recordOutcome,
  rehearsalOutcome,
  screenOutcome,
} from './shared/hypotheses.js'
export { missionIdentity } from './shared/identity.js'
export {
  BASELINE_VERSION,
  inspectPerformanceMission,
  k6FolderProblems,
  type LoadedPerformanceMission,
  loadPerformanceMission,
} from './shared/mission.js'
export { loadScreenMission } from './shared/screen-mission.js'
export { withServer } from './shared/versions.js'

const SCREEN_DEPS: ScreenDeps = { ...SCREEN_STEPS, assertSafe: assertSafeToLoad }

/** Record a screen, starting local versions only after the load safety check passes. */
export function runScreen(
  loaded: LoadedPerformanceMission,
  request: ScreenRequest,
  deps: ScreenDeps = SCREEN_DEPS,
): Promise<ScreenResult> {
  return runScreenWith(loaded, request, deps)
}
