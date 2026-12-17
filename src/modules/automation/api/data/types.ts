export interface DataIdentity {
  mission: string
  suite: string
  worker: string
  case: string
  attempt: string
}

export interface DataTarget {
  id: string
  origin: string
  authorization: string
}

export interface ScopedRoutine {
  id: string
  revision: string
  kind: string
  mode: 'create' | 'restore'
}

export interface DataPolicy {
  target: DataTarget
  adapter: string
  observer: string
  routines: readonly ScopedRoutine[]
}

interface ResourceSpec {
  key: string
  routine: string
  dependencies: readonly string[]
}

export type PlannedResource = ResourceSpec &
  ({ mode: 'create' } | { mode: 'restore'; reference: string; baseline: string })

export interface DataPlan {
  target: string
  area: string
  identity: DataIdentity
  baseline: string
  leaseMs: number
  stabilizationMs: number
  resources: readonly PlannedResource[]
}

export interface DataOwner {
  reservation: string
  epoch: number
  token: string
}

export interface AdapterContext {
  target: DataTarget
  owner: DataOwner
  plan: DataPlan
}

export interface ResourceContext extends AdapterContext {
  resource: PlannedResource
  routine: ScopedRoutine
  reference: string
  dependencies: readonly { key: string; id: string | null }[]
}

export interface OwnedResource {
  state: 'found'
  id: string
  reference: string
  area: string
  kind: string
  baseline?: string
}

export type LookupResult = OwnedResource | { state: 'absent' } | { state: 'ambiguous' }

export type Settlement = { status: 'settled'; evidence: string } | { status: 'pending' }

export interface DataAdapter {
  id: string
  target: DataTarget
  /** Prepare through the authorized routine. The independent lookup must then prove identity. */
  write(context: ResourceContext, existing: OwnedResource | null): Promise<string | null | void>
  lookup(context: ResourceContext): Promise<LookupResult>
  /** Certify that earlier operations cannot commit or produce new effects after cleanup starts. */
  settle(context: AdapterContext): Promise<Settlement>
  /** Atomically verify exact ownership and dependents, then delete or restore only this resource. */
  undo(context: ResourceContext, resource: OwnedResource): Promise<void>
}

export type CleanupState = 'clean' | 'recovered' | 'pending' | 'failed' | 'no-write'

export type CleanupReason =
  | 'not-finalized'
  | 'settlement-pending'
  | 'ambiguous-ownership'
  | 'readback-mismatch'
  | 'adapter-failed'
  | 'observation-pending'
  | 'observation-mismatch'
  | 'control-damage'
  | 'observer-failed'
  | null

export type ResourceStage = 'planned' | 'intent' | 'ready' | 'undoing' | 'undone'

export interface CleanupReceipt {
  schema: 1
  reservation: string
  target: string
  area: string
  identity: DataIdentity
  state: CleanupState
  reason: CleanupReason
  recovered: boolean
  resources: readonly {
    key: string
    id: string | null
    reference: string
    stage: ResourceStage
  }[]
  settlement: string | null
  observation: string | null
  abandonment: string | null
}

export type Observation =
  | { status: 'pending' }
  | {
      status: 'observed'
      stableForMs: number
      quiescent: boolean
      baselineRestored: boolean
      controlsUnchanged: boolean
      evidence: string
    }

export interface DataObserver {
  id: string
  verify(context: AdapterContext, receipt: CleanupReceipt): Promise<Observation>
}

export interface RecoveryAuthority {
  id: string
  confirmAbandoned(context: AdapterContext, leaseUntil: number): Promise<string | null>
}

export interface DataActions {
  write(key: string): Promise<string>
  effect<T>(
    keys: readonly string[],
    work: (resources: Readonly<Record<string, string>>, owner: DataOwner) => Promise<T>,
  ): Promise<T>
}

export type DataRun<T> =
  | { outcome: 'completed'; value: T; cleanup: CleanupReceipt }
  | { outcome: 'interrupted'; error: unknown; cleanup: CleanupReceipt }

export interface DataSession {
  id: string
  run<T>(work: (actions: DataActions) => Promise<T>): Promise<DataRun<T>>
}
