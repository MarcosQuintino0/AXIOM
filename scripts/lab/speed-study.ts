import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual, promisify } from 'node:util'

import { resolveProduct } from '../../src/cli/product/profile.js'
import { loadMission } from '../../src/core/session/mission.js'
import { loadRunState } from '../../src/core/session/state.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { hasReceipt } from '../../src/modules/product/journal.js'
import { engineEnvironment, openEngine, repository } from './investigation-engine.js'
import { openExercise } from './investigation-exercise.js'
import { type InvestigationWorkspace, prepareWorkspace } from './investigation-workspace.js'
import { checkLease, orderOf, type SpeedPair, speedReport, validPairs } from './speed-report.js'
import {
  checkRoute,
  expectedActions,
  expectedCommands,
  followRoute,
  lamp,
  lampMission,
  saveInputs,
} from './speed-route.js'

type Arm = 'A' | 'B'

const execute = promisify(execFile)
const worker = fileURLToPath(new URL('./speed-worker.ts', import.meta.url))
const missionTimeoutMs = 300_000
const maxOutputBytes = 4 * 1024 * 1024

/** The promise settles only after the process has ended, including when the timeout kills it. */
async function runWorker({ folder, registry }: InvestigationWorkspace): Promise<unknown> {
  const { stdout } = await execute(process.execPath, ['--import', 'tsx', worker, folder], {
    cwd: repository,
    env: {
      ...engineEnvironment(registry),
      LAB_VAGA: process.env.LAB_VAGA,
      LAB_PROJETO: process.env.LAB_PROJETO,
    },
    encoding: 'utf8',
    maxBuffer: maxOutputBytes,
    timeout: missionTimeoutMs,
    killSignal: 'SIGKILL',
    windowsHide: true,
  })
  const observed: unknown = JSON.parse(stdout)
  return observed
}

const routes: Record<Arm, (workspace: InvestigationWorkspace) => Promise<unknown>> = {
  // Disable only the external timing log in both arms. AXIOM still writes its own evidence.
  A: (workspace) =>
    followRoute(openEngine({ ...workspace, record: () => undefined }), workspace.root),
  B: runWorker,
}

async function runMission(arm: Arm, folder: string) {
  const server = await openExercise(lamp)
  try {
    const workspace = prepareWorkspace({ folder, ...lampMission }, server.url)
    saveInputs(workspace)
    return { workspace, observed: await routes[arm](workspace) }
  } finally {
    await server.close()
  }
}

/** Read the sealed session back from disk instead of trusting only the answers of the route. */
function checkEvidence({ root, registry }: InvestigationWorkspace) {
  const { hash } = loadMission(join(root, 'mission.json'))
  const state = loadRunState(join(root, '.qa', 'state.json'), hash)
  const runs = state.runs.map(({ id, status, replayOf }) => [id, status, replayOf])
  const expected = expectedActions.flatMap(({ run, replay }) => [
    [run, 'passed', undefined],
    [replay, 'passed', run],
  ])
  requireThat(isDeepStrictEqual(runs, expected), 'Unexpected runs in the session')
  requireThat(
    isDeepStrictEqual(
      state.events.map(({ command, status }) => [command, status]),
      expectedCommands.map((command) => [command, 'ok']),
    ),
    'Unexpected commands in the session',
  )
  const product = resolveProduct(root, registry)
  requireThat(product && hasReceipt(product, state) === true, 'Missing mission receipt on disk')
  requireThat(
    isDeepStrictEqual(
      [...product.scope.sources].sort(),
      lampMission.docs.map(({ id }) => id).sort(),
    ),
    'Unexpected sources in the product scope',
  )
}

/** Time the whole mission. The checks run after the clock stops. */
async function measureArm(arm: Arm, folder: string) {
  const started = performance.now()
  const { workspace, observed } = await runMission(arm, folder)
  const durationMs = performance.now() - started
  checkRoute(observed)
  checkEvidence(workspace)
  return { durationMs, observed }
}

async function measurePair(output: string, pair: number): Promise<SpeedPair> {
  const order = orderOf(pair)
  const measure = (arm: Arm) => measureArm(arm, join(output, 'pair-' + pair + '-' + arm))
  const startsWithA = order === 'AB'
  const first = await measure(startsWithA ? 'A' : 'B')
  const second = await measure(startsWithA ? 'B' : 'A')
  requireThat(isDeepStrictEqual(first.observed, second.observed), 'The arms observed differences')
  const armA = startsWithA ? first : second
  const armB = startsWithA ? second : first
  return { pair, order, msA: armA.durationMs, msB: armB.durationMs }
}

/** Create the output folder. It must be new, absolute and outside every Git checkout. */
export function claimOutput(path: string | undefined) {
  requireThat(path && isAbsolute(path), 'Expected an absolute output folder')
  const requested = resolve(path)
  const parent = realpathSync(dirname(requested))
  let current = parent
  let previous = ''
  while (current !== previous) {
    requireThat(!existsSync(join(current, '.git')), 'The output must stay outside Git repositories')
    previous = current
    current = dirname(current)
  }
  const output = join(parent, basename(requested))
  requireThat(!existsSync(output), 'Expected a new output folder')
  mkdirSync(output, { mode: 0o700 })
  return output
}

/** Measure one discarded pair and then the valid ones. Any failure leaves no result file. */
async function runStudy(args: readonly string[]) {
  checkLease(process.env)
  requireThat(args.length === 1, 'Usage: speed-study.ts <new output folder>')
  const output = claimOutput(args[0])
  await measurePair(output, 0)
  const pairs: SpeedPair[] = []
  for (let pair = 1; pair <= validPairs; pair++) pairs.push(await measurePair(output, pair))
  const file = join(output, 'result.json')
  writeFileSync(file, JSON.stringify(speedReport(pairs), null, 2) + '\n', { flag: 'wx' })
  return file
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await runStudy(process.argv.slice(2)))
  } catch (error) {
    console.error('Invalid comparison, no result was written.', error)
    process.exitCode = 1
  }
}
