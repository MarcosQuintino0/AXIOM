import type { MaintenanceContext, MaintenanceFinding } from '../model.js'
import type { ImpactReport, MaintenanceItem } from '../reports.js'
import { compareText } from '../view.js'
import { fileSignals } from './changed-files.js'
import { protectedHistory } from './history.js'
import { contractSignals } from './operations.js'
import { buildQueue } from './queue.js'
import { ruleSignals } from './rules.js'
import { openSuite, type Signal, sorted } from './suite.js'

const REASON =
  'O subconjunto afetado serve para iterar durante a manutenção. A aceitação exige a execução completa da suíte.'

function unique<T>(values: T[], key: (value: T) => string) {
  const found = new Map(values.map((value) => [key(value), value]))
  return [...found.keys()].sort(compareText).flatMap((item) => found.get(item) ?? [])
}

function changesOf(signals: Signal[], proofs: MaintenanceFinding[]): ImpactReport['changes'] {
  const changes: ImpactReport['changes'] = [
    ...signals.map(({ origin, subject, detail }) => ({ origin, id: subject, detail })),
    ...proofs.map((item) => ({
      origin: 'proof' as const,
      id: item.requirement ?? item.code,
      detail: item.message,
    })),
  ]
  return unique(changes, ({ origin, id, detail }) => JSON.stringify([origin, id, detail]))
}

function statusOf(queue: MaintenanceItem[], own: MaintenanceFinding[], all: MaintenanceFinding[]) {
  if (own.some((item) => item.severity === 'blocker')) return 'blocked'
  return queue.length || all.length ? 'review' : 'no-impact'
}

/**
 * Relate contract, rule, file and proof changes to the cases they reach and order the maintenance.
 * Deterministic, offline and read-only: the suite is parsed, never imported or executed.
 */
export async function planImpact(context: MaintenanceContext): Promise<ImpactReport> {
  const suite = openSuite(context)
  const signals = [...(await contractSignals(suite)), ...ruleSignals(suite), ...fileSignals(suite)]
  const queue = buildQueue(suite, signals)
  const { history, findings: own } = protectedHistory(context)
  const findings = unique([...context.findings, ...own], (item) =>
    JSON.stringify([
      item.severity,
      item.code,
      item.rule,
      item.requirement,
      item.file,
      item.message,
    ]),
  )
  return {
    schema: 1,
    kind: 'automation-impact',
    status: statusOf(queue, own, findings),
    scope: queue.some((item) => item.certainty === 'ambiguous') ? 'widened' : 'targeted',
    changes: changesOf(signals, own),
    queue,
    retest: {
      affected: sorted(queue.flatMap((item) => item.cases.map(({ id }) => id))),
      onAcceptance: sorted(context.inventory.cases.map(({ id }) => id)),
      reason: REASON,
    },
    history,
    findings,
  }
}
