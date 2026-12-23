import { requireThat as check } from '../../../../core/shared/assertions.js'
import { digest } from '../../../../core/shared/hash.js'
import { numericDrafts } from './bounds.js'
import { draft, type Field, groupFields, mergeSources } from './claims.js'
import { domainDrafts } from './domain.js'
import { presenceDrafts } from './presence.js'
import { sizeFieldDrafts } from './sizes.js'
import type { Candidate, Draft, OperationPlan, Persistence } from './types.js'

interface Target {
  operation: string
  endpoint?: string
  location: Candidate['location']
  field: string
}

function candidate(target: Target, built: Draft): Candidate {
  const { basis, question, sources, ...rest } = built
  const parts =
    target.location === 'operation'
      ? [target.operation, target.location]
      : [target.operation, target.location, target.field]
  return {
    id: [...parts, built.technique, built.variant].join('.'),
    definition: digest(
      JSON.stringify([
        target.operation,
        target.endpoint,
        target.location,
        target.field,
        built.technique,
        built.variant,
        built.input,
        basis,
      ]),
    ),
    ...target,
    ...rest,
    selected: true,
    expected: null,
    review: 'required',
    ...(built.status !== 'candidate' && { question: question ?? 'Revise este item.' }),
    sources: mergeSources(sources),
  }
}

function persistenceQuestion({ persists, proof }: Persistence) {
  if (persists === 'unknown') return 'Esta operação grava dados? Como conferir o efeito?'
  return proof === undefined ? 'Como ler o efeito gravado por esta operação?' : undefined
}

/** A POST is not proof of persistence: only an explicit declaration answers it. */
function persistenceDraft(declared: Persistence = { persists: 'unknown', sources: [] }): Draft[] {
  if (declared.persists === false) return []
  const question = persistenceQuestion(declared)
  const open = question !== undefined
  return [
    draft({
      technique: 'persistence',
      variant: 'readback',
      mandatory: !open,
      input: { mode: 'none' },
      value: open
        ? 'Persistência não declarada por completo'
        : 'Conferir o efeito: ' + declared.proof,
      basis: ['persistence', declared.persists, declared.proof ?? null],
      sources: declared.sources,
      gap: open,
      ...(question !== undefined && { question }),
    }),
  ]
}

/** Open doubts that belong to an operation, or to no operation at all. */
export function pendingCandidates(operation: string, notes: string[], endpoint?: string) {
  const target: Target = {
    operation,
    ...(endpoint !== undefined && { endpoint }),
    location: 'operation',
    field: '',
  }
  return [...new Set(notes)].map((note, index) =>
    candidate(
      target,
      draft({
        technique: 'review',
        variant: 'pending-' + (index + 1),
        mandatory: false,
        input: { mode: 'none' },
        value: 'Dúvida aberta',
        question: note,
        basis: ['pending', note],
        sources: [],
        gap: true,
      }),
    ),
  )
}

function fieldDrafts(field: Field) {
  return [
    ...presenceDrafts(field),
    ...numericDrafts(field),
    ...sizeFieldDrafts(field),
    ...domainDrafts(field),
  ]
}

/** Merge identical records and tell apart the ones that came from disagreeing sources. */
function distinct(candidates: Candidate[]) {
  const byId = Map.groupBy(candidates, (item) => item.id)
  return [...byId.values()].flatMap((group) => {
    const byDefinition = Map.groupBy(group, (item) => item.definition)
    const merged = [...byDefinition.values()].flatMap((same) => {
      const first = same[0]
      return first
        ? [{ ...first, sources: mergeSources(same.flatMap((item) => item.sources)) }]
        : []
    })
    if (merged.length < 2) return merged
    return merged.map((item) => ({ ...item, id: item.id + '.alt-' + item.definition.slice(0, 8) }))
  })
}

/** Every candidate of one operation, in declaration order. */
export function operationCandidates(plan: OperationPlan): Candidate[] {
  const base = {
    operation: plan.id,
    ...(plan.endpoint !== undefined && { endpoint: plan.endpoint }),
  }
  const fields = groupFields(plan.fields).flatMap((field) =>
    fieldDrafts(field).map((built) =>
      candidate({ ...base, location: field.location, field: field.name }, built),
    ),
  )
  const operation: Target = { ...base, location: 'operation', field: '' }
  const result = distinct([
    ...persistenceDraft(plan.persistence).map((built) => candidate(operation, built)),
    ...pendingCandidates(plan.id, plan.pending, plan.endpoint),
    ...fields,
  ])
  check(
    new Set(result.map((item) => item.id)).size === result.length,
    'Candidate ids collide in operation ' + plan.id + '; rename the conflicting fields',
  )
  return result
}
