import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { choice, entries, fields, label, runLabel } from '../../product-map/validation.js'
import { collectContrast } from '../collect.js'
import type { Checkpoint, Observation, Scope } from '../diagnostics/types.js'
import { strictJson } from '../json.js'
import { exactNumbers } from './values.js'

/** Reviewed attempt that supports a gate, with the logical project name of its capture. */
export interface Origin {
  binding: string
  testRevision: string
  run: string
  caseId: string
  project: string
}

/** Reviewed attempt with the effect and the typed observations of its own trace. */
export interface Execution extends Origin {
  scope?: Scope
  /** Deployment token and native attempt, which bind evidence files to this run. */
  delivery?: string
  attempt?: { run: string; repeat: number; retry: number }
  effect: Checkpoint
  observations: Pick<Observation, 'subject' | 'value'>[]
}

function key({ binding, testRevision, run, caseId, project }: Origin) {
  return JSON.stringify([binding, testRevision, run, caseId, project])
}

function parseLink(value: unknown) {
  const raw = fields(value, 'binding project plan side evidenceHash reviewer approved counterpart')
  return {
    binding: label(raw.binding),
    plan: label(raw.plan, 512),
    side: choice(raw.side, ['baseline', 'contrast']),
    evidenceHash: label(raw.evidenceHash),
  }
}

async function linkExecutions(root: string, link: ReturnType<typeof parseLink>) {
  const { proof, data } = await collectContrast(root, link.plan, (text) =>
    strictJson(text, exactNumbers),
  )
  check(proof.evidenceHash === link.evidenceHash, 'Evidence changed during the gate')
  const { attempts, scope } = proof[link.side]
  return attempts.map(({ attempt, traceIndex }): Execution => {
    const events = data[link.side].traces[traceIndex]?.events ?? []
    return {
      scope,
      binding: link.binding,
      testRevision: scope.testRevision,
      run: runLabel(JSON.stringify([attempt.run, attempt.repeat, attempt.retry])),
      caseId: attempt.caseId,
      project: scope.project,
      delivery: data[link.side].delivery,
      attempt: { run: attempt.run, repeat: attempt.repeat, retry: attempt.retry },
      effect: data.effect,
      observations: events.filter((event) => event.kind === 'observation'),
    }
  })
}

/** Attach the captured values to the origins that the gate already validated. */
export async function readExecutions(root: string, reviewPath: string, origins: Origin[]) {
  const raw = fields(await readMapJson(root, reviewPath, strictJson), 'schema delivery links')
  const executions = new Map<string, Execution>()
  for (const link of entries(raw.links, parseLink, 250))
    for (const item of await linkExecutions(root, link)) executions.set(key(item), item)
  return origins.map((origin) => {
    const execution = executions.get(key(origin))
    check(execution, 'Missing captured values for binding ' + origin.binding)
    return execution
  })
}
