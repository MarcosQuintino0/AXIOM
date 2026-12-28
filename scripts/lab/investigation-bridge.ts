import { isDeepStrictEqual } from 'node:util'

import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { agentContext, assertNoLocations, recordOf } from './investigation-context.js'
import { type InvestigationEngine, openEngine, repository } from './investigation-engine.js'
import {
  type ExerciseRecord,
  isExerciseRecord,
  openExercise,
  parseSequence,
  type Simulator,
} from './investigation-exercise.js'
import {
  type InvestigationWorkspace,
  prepareWorkspace,
  type WorkspaceInput,
} from './investigation-workspace.js'

const request = 'Procure bugs e execute os testes'

export interface BridgeOptions extends WorkspaceInput {
  run: Simulator
}

export interface InvestigationBridge {
  /** What the agent may see. It never holds a local path or the address of the simulator. */
  context: Record<string, unknown>
  /** Return the result observed by the engine. Calls run one at a time, in order. */
  execute: (steps: ExerciseRecord[]) => Promise<ExerciseRecord>
  /** Seal the session and stop the server. The folder stays with its evidence. */
  close: () => Promise<void>
}

interface Session {
  workspace: InvestigationWorkspace
  engine: InvestigationEngine
  server: Awaited<ReturnType<typeof openExercise>>
}

function planFor(sequence: ExerciseRecord[]) {
  return {
    steps: [
      { action: 'api', method: 'POST', url: '/exercise', body: sequence, saveAs: 'exercise' },
      {
        action: 'assert',
        actual: { ref: 'exercise', path: ['status'] },
        operator: 'equals',
        expected: 200,
      },
    ],
  }
}

/** Read the API response recorded by the engine, or fail with what it recorded instead. */
export function observedResult(result: unknown) {
  const { id, status, observations, error } = recordOf(result)
  requireThat(typeof id === 'string', 'Expected an AXIOM run')
  const steps = arrayOf(observations, isRecord) ? observations : []
  const response = steps.find(({ step, action }) => step === 1 && action === 'api')?.value
  const { body } = recordOf(response)
  if (status !== 'passed' || !isExerciseRecord(body))
    throw new Error('AXIOM did not observe a valid result for this sequence', {
      cause: body ?? error,
    })
  return { id, body }
}

async function exercise({ workspace, engine }: Session, sequence: ExerciseRecord[], order: number) {
  const plan = workspace.save('sequence-' + order, planFor(sequence))
  const original = observedResult(await engine.json('run', plan))
  const repeated = observedResult(await engine.json('replay', original.id))
  const reproduced = isDeepStrictEqual(repeated.body, original.body)
  workspace.record('sequence', {
    order,
    steps: sequence.length,
    run: original.id,
    replay: repeated.id,
    reproduced,
  })
  requireThat(reproduced, 'The replay observed another result. The simulator must be repeatable')
  return original.body
}

async function finish({ workspace, engine, server }: Session, sequences: number) {
  try {
    const report = workspace.save('report', {
      summary: 'Sequências solicitadas pela investigação no laboratório: ' + sequences + '.',
      findings: [],
      discarded: [],
      limitations: ['As conclusões do agente são registradas e avaliadas fora desta sessão.'],
    })
    const closed = await engine.json('close', report)
    const recorded = recordOf(recordOf(closed).productReceipt).status === 'recorded'
    workspace.record('closed', { sequences, recorded })
    requireThat(recorded, 'AXIOM sealed the report without recording its receipt')
  } finally {
    await server.close()
  }
}

/** The engine locks its session, so every operation waits for the previous one. */
function operations(session: Session): Pick<InvestigationBridge, 'execute' | 'close'> {
  let queue: Promise<unknown> = Promise.resolve()
  let closing: Promise<void> | undefined
  let sequences = 0
  return {
    async execute(steps) {
      requireThat(!closing, 'The investigation session is closed')
      const sequence = parseSequence(steps)
      const order = ++sequences
      const turn = queue.then(() => exercise(session, sequence, order))
      // A refused sequence belongs to its caller and does not block the next one.
      queue = turn.catch(() => undefined)
      return turn
    },
    close() {
      closing ??= queue.then(() => finish(session, sequences))
      return closing
    },
  }
}

function recordLookup({ record }: InvestigationWorkspace, product: unknown) {
  const { outcome, counts } = recordOf(recordOf(product).knowledgeUsage)
  const { hits } = recordOf(counts)
  record('knowledge', {
    outcome: typeof outcome === 'string' ? outcome : null,
    hits: typeof hits === 'number' ? hits : null,
  })
}

/**
 * Connect an external agent to the real investigation path: a temporary authorized mission, the
 * product entry, and one engine run with its replay per sequence. Each engine command has its own
 * process and settings, so parallel sessions only need different folders. Any refusal throws.
 */
export async function openBridge(options: BridgeOptions): Promise<InvestigationBridge> {
  const { ticket, manual, withKnowledge, run, folder } = options
  const server = await openExercise(run)
  try {
    const workspace = prepareWorkspace(options, server.url)
    const engine = openEngine(workspace)
    const product = await engine.json('product', request)
    recordLookup(workspace, product)
    const orientation = await engine.text('orient')
    const context = agentContext({ ticket, manual, withKnowledge, product, orientation })
    assertNoLocations(context, [folder, workspace.folder, repository, server.url])
    return { context, ...operations({ workspace, engine, server }) }
  } catch (error) {
    await server.close()
    throw error
  }
}
