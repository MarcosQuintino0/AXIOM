import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { compactContext } from '../knowledge-transport.js'
import { runContext } from '../knowledge-usage/context.js'
import { openMission } from '../knowledge-usage/mission.js'
import type { Exercise } from './cases.js'
import { type Challenge, challengeCollection } from './challenge.js'
import { collection } from './collection.js'
import { coverage, positions, verifyEvidence } from './measure.js'

const switches = ['--continuation', '--definitions', '--reviews', '--terminology']
const variants = ['default', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10'] as const
type Variant = (typeof variants)[number]
type Case = Exercise | Challenge

/** One observation of the same context interface used by the operator. */
function invoke(root: string, query: string, variant: Variant) {
  const flags = switches.slice(0, variants.indexOf(variant))
  const args = [root, 'scope.json', 'catalog.json', 'investigate', query, ...flags]
  const mission = variant === 'V9' || variant === 'V10' ? openMission(true) : undefined
  const start = performance.now()
  const outcome = mission ? mission.query(args) : runContext(args)
  requireThat(outcome.ok, 'Failed synthetic request')
  const result = outcome.result
  const packet = variant === 'V10' ? compactContext(result) : result
  const wire = JSON.stringify(packet)
  const elapsed = performance.now() - start
  const summary = mission?.close('finished')
  requireThat(
    !summary || (summary.collection === 'observed' && summary.counts.succeeded === 1),
    'Missing observation',
  )
  return { result, packet, elapsed, observed: !!summary, bytes: Buffer.byteLength(wire) }
}

function grade(exercise: Case, variant: Variant, run: ReturnType<typeof invoke>) {
  const { result, elapsed, observed, bytes } = run
  const groups = positions(result.hits)
  const lines = groups.flat()
  requireThat(
    result.usedChars === result.context.length && result.usedChars <= 6000 && groups.length <= 5,
    'Context exceeded study budget',
  )
  requireThat(new Set(lines).size === lines.length, 'Repeated synthetic citation')
  const outside = lines.filter((line) => !exercise.required.includes(line))
  return {
    variant,
    ...coverage(exercise.required, groups),
    empty: !lines.length,
    lines: lines.length,
    attached: lines.length - groups.length,
    outside: outside.length,
    conflicts: result.conflicts.length,
    alerts: result.alerts?.length ?? 0,
    action: result.nextAction,
    chars: result.usedChars,
    bytes,
    observed,
    ms: elapsed,
  }
}

export type PacketSink = (variant: Variant, packet: ReturnType<typeof invoke>['packet']) => void

/** Rotate execution order, but return the variants in stable order. No synthetic keys go to the sink. */
export function compareCase(exercise: Case, offset: number, send?: PacketSink) {
  const root = mkdtempSync(join(tmpdir(), 'qa-study-'))
  try {
    const setup =
      'category' in exercise ? challengeCollection(root, exercise) : collection(root, exercise)
    writeFileSync(join(root, 'scope.json'), JSON.stringify(setup.scope))
    const view = setup.read()
    const order = offset % variants.length
    const sequence = [...variants.slice(order), ...variants.slice(0, order)]
    const unchanged = new Set<string>()
    const rows = sequence.map((variant) => {
      const run = invoke(root, exercise.query, variant)
      verifyEvidence(exercise, view, run.result.hits)
      if (variant === 'V8' || variant === 'V9' || variant === 'V10')
        unchanged.add(JSON.stringify(run.result))
      send?.(variant, run.packet)
      return grade(exercise, variant, run)
    })
    requireThat(unchanged.size === 1, 'Monitoring or transport changed the underlying response')
    rows.sort((a, b) => variants.indexOf(a.variant) - variants.indexOf(b.variant))
    return { id: exercise.id, category: 'category' in exercise ? exercise.category : 'open', rows }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

type Row = ReturnType<typeof grade>
function totals(rows: Row[]) {
  const eligible = rows.filter((r) => r.hit5 !== null)
  const absent = rows.filter((r) => r.hit5 === null)
  const sum = (name: 'lines' | 'attached' | 'outside' | 'chars' | 'bytes') =>
    rows.reduce((n, r) => n + r[name], 0)
  return {
    cases: rows.length,
    eligible: eligible.length,
    hit5: eligible.filter((r) => r.hit5).length,
    complete5: eligible.filter((r) => r.complete5).length,
    noEvidence: absent.length,
    noHitsWhenAbsent: absent.filter((r) => r.empty).length,
    observed: rows.filter((r) => r.observed).length,
    lines: sum('lines'),
    attached: sum('attached'),
    outside: sum('outside'),
    chars: sum('chars'),
    bytes: sum('bytes'),
  }
}

/** Local report for public exercises or a separately authored synthetic suite. */
export function compareSuite(cases: Case[]) {
  const observations = cases.map((exercise, index) => compareCase(exercise, index))
  const summary = variants.map((variant, index) => {
    const rows = observations.flatMap((group) =>
      group.rows.filter((row) => row.variant === variant),
    )
    const prior = observations.map((group) => group.rows[index - 1]?.complete5)
    return {
      variant,
      ...totals(rows),
      gained: rows.filter((r, i) => r.complete5 && prior[i] === false).length,
      lost: rows.filter((r, i) => r.complete5 === false && prior[i] === true).length,
    }
  })
  return {
    protocol: 'knowledge-comparison/1',
    corpus: digest(JSON.stringify(cases)),
    summary,
    observations,
  }
}
