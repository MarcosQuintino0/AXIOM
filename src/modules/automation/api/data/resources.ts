import type { DataJournal } from './journal.js'
import { saveSnapshot } from './journal.js'
import type { Snapshot } from './snapshot.js'
import { adapterContext } from './snapshot.js'
import type { DataActions, DataAdapter, LookupResult, ResourceContext } from './types.js'
import { isLabel, isRecord } from './validation.js'

function resourceAt(snapshot: Snapshot, index: number) {
  const resource = snapshot.plan.resources[index]
  const state = snapshot.resources[index]
  const routine = snapshot.routines[index]
  if (!resource || !state || !routine) throw new Error('Unknown API data resource')
  const context: ResourceContext = {
    ...adapterContext(snapshot),
    resource: structuredClone(resource),
    routine: { ...routine },
    reference: state.reference,
    dependencies: resource.dependencies.map((key) => ({
      key,
      id: snapshot.resources.find((entry) => entry.key === key)?.id ?? null,
    })),
  }
  return { context, state }
}

function indexOfResource(snapshot: Snapshot, key: string) {
  return snapshot.resources.findIndex((entry) => entry.key === key)
}

function classifyLookup(
  value: unknown,
  context: ResourceContext,
  knownId: string | null,
): LookupResult {
  if (isRecord(value) && value.state === 'absent') return { state: 'absent' }
  if (
    !isRecord(value) ||
    value.state !== 'found' ||
    !isLabel(value.id) ||
    value.reference !== context.reference ||
    value.area !== context.plan.area ||
    value.kind !== context.routine.kind ||
    (knownId !== null && value.id !== knownId)
  )
    return { state: 'ambiguous' }
  return {
    state: 'found',
    id: value.id,
    reference: context.reference,
    area: context.plan.area,
    kind: context.routine.kind,
    ...(isLabel(value.baseline) ? { baseline: value.baseline } : {}),
  }
}

async function lookup(adapter: DataAdapter, context: ResourceContext, knownId: string | null) {
  return classifyLookup(await adapter.lookup(structuredClone(context)), context, knownId)
}

function assertInitialState(context: ResourceContext, before: LookupResult) {
  const { resource } = context
  const valid =
    resource.mode === 'create'
      ? before.state === 'absent'
      : before.state === 'found' && before.baseline === resource.baseline
  if (!valid)
    throw new Error('API data resource precondition could not be confirmed: ' + resource.key)
}

async function writeResource(
  journal: DataJournal,
  snapshot: Snapshot,
  adapter: DataAdapter,
  key: string,
) {
  const { context, state } = resourceAt(snapshot, indexOfResource(snapshot, key))
  const prerequisites = context.dependencies.every((dependency) =>
    snapshot.resources.some((entry) => entry.key === dependency.key && entry.stage === 'ready'),
  )
  if (state.stage !== 'planned' || !prerequisites)
    throw new Error('API data resource was already written or its dependencies are unavailable')
  const before = await lookup(adapter, context, null)
  assertInitialState(context, before)
  state.id = before.state === 'found' ? before.id : null
  state.stage = 'intent'
  saveSnapshot(journal, snapshot, 'write-intent')
  const responseId = await adapter.write(
    structuredClone(context),
    before.state === 'found' ? before : null,
  )
  if (responseId !== undefined && responseId !== null) {
    if (!isLabel(responseId) || (state.id !== null && responseId !== state.id))
      throw new Error('API data write returned an inconsistent resource identifier')
    state.id = responseId
    saveSnapshot(journal, snapshot, 'write-response')
  }
  const after = await lookup(adapter, context, state.id)
  if (after.state !== 'found')
    throw new Error('API data resource identity could not be confirmed: ' + key)
  state.id = after.id
  state.stage = 'ready'
  saveSnapshot(journal, snapshot, 'resource-ready')
  return after.id
}

async function readyResource(snapshot: Snapshot, adapter: DataAdapter, key: string) {
  const { context, state } = resourceAt(snapshot, indexOfResource(snapshot, key))
  if (state.stage !== 'ready' || state.id === null)
    throw new Error('API data effect requires prepared resources: ' + key)
  const existing = await lookup(adapter, context, state.id)
  if (existing.state !== 'found') throw new Error('API data effect lost resource ownership: ' + key)
  return [key, existing.id] as const
}

function mayUndo(context: ResourceContext, found: LookupResult) {
  return found.state === 'found' || (context.resource.mode === 'create' && found.state === 'absent')
}

function isRestored(context: ResourceContext, found: LookupResult) {
  const { resource } = context
  return resource.mode === 'create'
    ? found.state === 'absent'
    : found.state === 'found' && found.baseline === resource.baseline
}

/** Reconcile one intended write, including an ID lost before the response arrived. */
export async function undoResource(
  journal: DataJournal,
  snapshot: Snapshot,
  adapter: DataAdapter,
  index: number,
) {
  const { context, state } = resourceAt(snapshot, index)
  if (state.stage === 'planned') return null
  const before = await lookup(adapter, context, state.id)
  if (state.stage === 'undone' && isRestored(context, before)) return null
  if (!mayUndo(context, before)) return 'ambiguous-ownership'
  if (before.state === 'found') state.id = before.id
  if (before.state === 'found') {
    state.stage = 'undoing'
    saveSnapshot(journal, snapshot, 'undo-intent')
    await adapter.undo(structuredClone(context), before)
  }
  const after = await lookup(adapter, context, state.id)
  if (!isRestored(context, after)) return 'readback-mismatch'
  state.stage = 'undone'
  saveSnapshot(journal, snapshot, 'resource-undone')
  return null
}

/** Serialize admitted mutations and reject work after the session releases its lease. */
export function createActions(journal: DataJournal, snapshot: Snapshot, adapter: DataAdapter) {
  let closed = false
  let inflight: Promise<void> | undefined
  let failure: { error: unknown } | undefined
  function perform<T>(operation: () => Promise<T>) {
    if (closed || inflight || failure)
      return Promise.reject(new Error('API data mutations must be awaited within a single session'))
    const result = Promise.resolve().then(operation)
    // Always drain the current operation before cleanup, even when the caller forgot to await it.
    inflight = result.then(clearInflight, (error: unknown) => {
      failure = { error }
      clearInflight()
    })
    return result
  }
  function clearInflight() {
    inflight = undefined
  }
  const actions: DataActions = {
    write: (key) => perform(() => writeResource(journal, snapshot, adapter, key)),
    effect(keys, work) {
      return perform(async () => {
        if (keys.length === 0 || new Set(keys).size !== keys.length)
          throw new Error('API data effect requires unique resource keys')
        const resources = await Promise.all(
          keys.map((key) => readyResource(snapshot, adapter, key)),
        )
        saveSnapshot(journal, snapshot, 'effect-intent')
        return work(Object.freeze(Object.fromEntries(resources)), { ...snapshot.owner })
      })
    },
  }
  return {
    actions,
    async close() {
      closed = true
      const pending = inflight
      await pending
      return { pending: pending !== undefined, failure }
    },
  }
}
