import {
  type countMutants,
  criticalFile,
  type Observation,
  pilotTargets,
  summarizePilot,
} from './summary.js'

type Score = ReturnType<typeof countMutants>

function criterion(scope: string, score: Score) {
  const { generated, killed, calibrationTarget, meetsTarget } = score
  const required = Math.ceil((generated * calibrationTarget) / 100)
  return {
    scope,
    generated,
    killed,
    minimumPercent: calibrationTarget,
    required,
    shortfall: Math.max(0, required - killed),
    meetsTarget,
    // Below this resolution even a single survivor makes the target unreachable.
    coarseSample: required === generated,
  }
}

/** Only the combined pilot and the selected critical policy file are blocking criteria. */
export function evaluatePilot(mutants: readonly Observation[], baseline: boolean) {
  const summary = summarizePilot(mutants, pilotTargets)
  const critical = summary.files.find((row) => row.file === criticalFile)
  if (!critical) throw new Error('Missing critical policy measurement.')
  const criteria = [criterion('combined', summary.total), criterion(critical.file, critical)]
  const incomplete = summary.total.other + summary.total.timeout > 0
  const below = criteria.some((row) => !row.meetsTarget)
  const decision = {
    scope: 'two-file-pilot',
    projectEvidence: 'insufficient',
    mode: baseline ? 'advisory' : 'enforced',
    outcome: incomplete ? 'incomplete' : below ? 'below-target' : 'meets-target',
    blocking: incomplete || (!baseline && below),
    criteria,
  } as const
  return { ...summary, decision }
}

type Decision = ReturnType<typeof evaluatePilot>['decision']

/** Report raw fractions even when the displayed percentage would round up to the threshold. */
export function explainDecision(decision: Decision) {
  const lines = [
    'Mutation pilot (' + decision.mode + '): ' + decision.outcome + '.',
    'Two files only. Insufficient sample for a project-wide decision.',
  ]
  for (const row of decision.criteria) {
    const status = row.meetsTarget ? 'MET' : 'MISSED'
    lines.push(
      `${status} ${row.scope}: ${row.killed}/${row.generated} killed, target >= ` +
        `${row.minimumPercent}%, minimum ${row.required}, shortfall ${row.shortfall}.`,
    )
    if (row.coarseSample)
      lines.push('Small sample for ' + row.scope + ': one survivor would miss the target.')
  }
  return lines.join('\n')
}

/** Call after saving the report so the periodic job retains evidence when validation fails. */
export function enforceDecision(decision: Decision) {
  if (decision.outcome === 'incomplete')
    throw new Error('Mutation pilot incomplete. Review the raw report.')
  if (decision.blocking) {
    const failed = decision.criteria.filter((row) => !row.meetsTarget).map((row) => row.scope)
    throw new Error('Mutation pilot below target for ' + failed.join(', ') + '.')
  }
}
