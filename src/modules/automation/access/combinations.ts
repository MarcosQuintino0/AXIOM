import { requireThat as check } from '../../../core/shared/assertions.js'
import {
  type AccessMatrix,
  type AccessOperation,
  type AccessProfile,
  type Combination,
  type CsrfCondition,
  csrfConditions,
  type Ownership,
  ownershipKinds,
  type Session,
} from './model.js'

const combinationLimit = 5000

export interface Expanded {
  combination: Combination
  /** Set when the combination has no meaning, whatever the matrix decides. */
  structural?: string
}

/** Build the readable and stable identity shared by combinations and decisions. */
export function combinationId(point: Omit<Combination, 'id'>) {
  const base = [point.operation, point.profile, point.ownership, point.session].join('.')
  return point.csrf ? base + '.csrf-' + point.csrf : base
}

/** An anonymous caller owns nothing, so its single ownership is not-applicable. */
function ownershipsFor(operation: AccessOperation, profile: AccessProfile): Ownership[] {
  if (!profile.anonymous) return operation.ownerships
  return ownershipKinds.filter(
    (kind) => kind === 'not-applicable' || operation.ownerships.includes(kind),
  )
}

function structuralReason(
  operation: AccessOperation,
  profile: AccessProfile,
  ownership: Ownership,
  session: Session,
) {
  if (profile.anonymous && ownership !== 'not-applicable') return 'Perfil anônimo não possui dados.'
  if (profile.anonymous && session !== 'absent') return 'Perfil anônimo não tem sessão.'
  if (!profile.anonymous && session === 'absent') return 'Sem sessão, não há perfil identificado.'
  if (!profile.anonymous && operation.credentials === 'none')
    return 'A operação não envia credencial.'
  return undefined
}

function csrfApplies(operation: AccessOperation, session: Session) {
  return operation.credentials === 'cookie' && operation.csrf === 'yes' && session !== 'absent'
}

function point(
  operation: AccessOperation,
  profile: AccessProfile,
  ownership: Ownership,
  { session, csrf }: { session: Session; csrf?: CsrfCondition | undefined },
): Combination {
  const values = {
    operation: operation.id,
    profile: profile.id,
    ownership,
    session,
    ...(csrf && { csrf }),
  }
  return { id: combinationId(values), ...values }
}

function expandSession(
  operation: AccessOperation,
  profile: AccessProfile,
  ownership: Ownership,
  session: Session,
): Expanded[] {
  const structural = structuralReason(operation, profile, ownership, session)
  if (structural) {
    return [{ combination: point(operation, profile, ownership, { session }), structural }]
  }
  const conditions = csrfApplies(operation, session) ? csrfConditions : [undefined]
  return conditions.map((csrf) => ({
    combination: point(operation, profile, ownership, { session, csrf }),
  }))
}

function rawSize(matrix: AccessMatrix) {
  let total = 0
  for (const operation of matrix.operations) {
    const conditions = operation.credentials === 'cookie' && operation.csrf === 'yes' ? 3 : 1
    for (const profile of matrix.profiles) {
      total += ownershipsFor(operation, profile).length * matrix.sessions.length * conditions
    }
  }
  return total
}

/** Enumerate the bounded product of one operation, refusing oversized matrices beforehand. */
export function expandOperation(matrix: AccessMatrix, operation: AccessOperation): Expanded[] {
  check(
    rawSize(matrix) <= combinationLimit,
    'Access matrix exceeds ' + combinationLimit + ' combinations; split it',
  )
  return matrix.profiles.flatMap((profile) =>
    ownershipsFor(operation, profile).flatMap((ownership) =>
      matrix.sessions.flatMap((session) => expandSession(operation, profile, ownership, session)),
    ),
  )
}
