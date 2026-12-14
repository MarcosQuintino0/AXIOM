import type { BudgetRemaining, Operation } from '../contracts/planning.js'
import { challenge } from './challenges.js'
import { interaction } from './interactions.js'
import { nameKey } from './portfolio/catalog.js'
import { reviewRuns } from './portfolio/evidence.js'
import type { OperationAudit, OperationSummary, PortfolioContext } from './portfolio/types.js'

export { declareOperations, pendingCases, validateOperationLinks } from './portfolio/catalog.js'
export type { OperationSummary, StepRef } from './portfolio/types.js'

const priorities = { low: 1, medium: 2, high: 3 }

function prioritizeGaps(operations: OperationSummary[], limit: number) {
  const gaps = operations
    .filter((operation) => operation.status !== 'verified')
    .sort((a, b) => priorities[b.priority] - priorities[a.priority] || a.probes - b.probes)
  const selected = []
  const areas = new Set()
  while (selected.length < limit && gaps.length) {
    const diverse = gaps.findIndex((operation) => !areas.has(nameKey(operation.area)))
    const [operation] = gaps.splice(Math.max(0, diverse), 1)
    if (!operation) break
    const { name, priority, area, status, probe } = operation
    areas.add(nameKey(area))
    selected.push({
      name,
      priority,
      area,
      status,
      action: probe
        ? 'Confira com uma asserção o valor retornado ou o efeito observado.'
        : 'Exercite a operação com uma entrada válida e confira o resultado.',
      ...(probe ? { probe } : {}),
    })
  }
  return selected
}

function recommendations(operations: OperationSummary[], left: BudgetRemaining | undefined) {
  if (!left || left.stop) return []
  const limit = Math.min(3, left.runs, Math.floor(left.steps / 2))
  const selected = prioritizeGaps(operations, limit)
  if (selected.length || left.runs < 2 || left.steps < 4) return selected
  return operations
    .filter(
      (x) =>
        x.status === 'verified' &&
        (x.bodyShapes === 1 || x.onlyBoolean !== undefined) &&
        x.check?.outcome === 'passed',
    )
    .sort((a, b) => priorities[b.priority] - priorities[a.priority] || a.checks - b.checks)
    .slice(0, Math.min(limit, left.runs - 1))
    .map(({ name, area, priority, status, bodyShapes, onlyBoolean }) => ({
      name,
      area,
      priority,
      status,
      bodyShapes,
      action:
        onlyBoolean !== undefined
          ? 'Só foi conferido o resultado booleano ' +
            onlyBoolean +
            '. Se a regra admitir os dois lados, altere um único componente para obter ' +
            !onlyBoolean +
            '.'
          : 'Só uma estrutura de entrada conferida. Se permitido pelo contrato, varie um campo opcional, tipo ou composição e mantenha um controle.',
    }))
}

function prepareAudit(operations: Operation[]) {
  return new Map<string, OperationAudit>(
    operations.map((item) => [
      nameKey(item.name),
      {
        ...item,
        probes: 0,
        checks: 0,
        shapes: new Set(),
        booleanResults: new Set(),
        groups: new Map(),
        models: new Map(),
      },
    ]),
  )
}

type PortfolioSummary = {
  total: number
  unprobed: number
  probed: number
  verified: number
  operations: OperationSummary[]
  next: ReturnType<typeof recommendations>
  challenge?: { operation: string } & NonNullable<ReturnType<typeof challenge>>
  interaction?: { operation: string } & NonNullable<ReturnType<typeof interaction>>
}

function suggestFollowUp(result: PortfolioSummary, byName: Map<string, OperationAudit>) {
  for (const op of [...byName.values()].sort(
    (a, b) => priorities[b.priority] - priorities[a.priority],
  )) {
    const alternative = challenge(op.models)
    if (alternative && !result.challenge) result.challenge = { operation: op.name, ...alternative }
    const suggestion = interaction(op.groups)
    if (suggestion) {
      result.interaction = { operation: op.name, ...suggestion }
      break
    }
  }
}

/** Summarize observed operation coverage and propose the next checks. */
export function portfolio(
  ctx: PortfolioContext,
  left?: BudgetRemaining,
): PortfolioSummary | undefined {
  if (!ctx.state.operations?.length) return undefined
  const byName = prepareAudit(ctx.state.operations)
  reviewRuns(ctx, byName)
  const operations: OperationSummary[] = [...byName.values()].map(
    ({ shapes, booleanResults, groups: _groups, models: _models, ...item }) => ({
      ...item,
      bodyShapes: shapes.size,
      ...(booleanResults.size === 1 ? { onlyBoolean: [...booleanResults][0] } : {}),
      status: item.checks ? 'verified' : item.probes ? 'probed' : 'unprobed',
    }),
  )
  const counts = { unprobed: 0, probed: 0, verified: 0 }
  for (const operation of operations) counts[operation.status]++
  const result: PortfolioSummary = {
    total: operations.length,
    ...counts,
    operations,
    next: ctx.state.closed ? [] : recommendations(operations, left),
  }
  if (
    !ctx.state.closed &&
    left &&
    !left.stop &&
    left.runs >= 2 &&
    left.steps >= 4 &&
    ctx.mission?.mode !== 'ticket'
  ) {
    suggestFollowUp(result, byName)
  }
  return result
}
