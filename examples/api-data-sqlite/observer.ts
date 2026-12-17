import { randomUUID } from 'node:crypto'
import { lstat, open, realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

import type {
  AdapterContext,
  CleanupReceipt,
  DataObserver,
} from '../../src/modules/automation/api/data/index.js'
import { area, authorizeArea, baselineReference, policy } from './config.js'
import { findFixture, inTransaction, isSettled, readControl, withDatabase } from './database.js'
import { diagnose } from './diagnostics.js'

function sample(path: string, context: AdapterContext, receipt: CleanupReceipt) {
  return withDatabase(path, true, (db) =>
    inTransaction(db, 'BEGIN', () => {
      const remainder = db
        .prepare('SELECT 1 FROM fixtures WHERE area = ? OR reservation = ? LIMIT 1')
        .get(context.plan.area, context.owner.reservation)
      const knownFixture = receipt.resources.some(({ id, reference }) => {
        const found = findFixture(db, id ?? '', reference)
        return found.length > 0
      })
      return {
        areaRestored: remainder === undefined && !knownFixture,
        control: readControl(db),
        quiescent: isSettled(db, context),
      }
    }),
  )
}

/** Capture the synthetic negative control before the fixture writer can run. */
export async function captureBaseline(path: string, directory: string) {
  const baseline = withDatabase(path, true, (db) =>
    inTransaction(db, 'BEGIN', () => ({
      areaEmpty:
        db.prepare('SELECT 1 FROM fixtures WHERE area = ? LIMIT 1').get(area) === undefined,
      control: readControl(db),
    })),
  )
  if (!baseline.areaEmpty || baseline.control.length !== 1)
    throw new Error('SQLite example requires an empty area and exactly one baseline control')
  await writeFile(join(directory, baselineReference), JSON.stringify(baseline), { flag: 'wx' })
}

async function readBaseline(directory: string) {
  const path = join(directory, baselineReference)
  if (!(await lstat(dirname(path))).isDirectory())
    throw new Error('SQLite baseline requires a local evidence directory')
  const entry = await lstat(path, { bigint: true })
  if (!entry.isFile() || (await realpath(path)) !== path)
    throw new Error('SQLite baseline requires a regular file in the evidence directory')
  const source = await open(path, 'r')
  try {
    // Read the checked file through the same handle used to verify its identity.
    const current = await source.stat({ bigint: true })
    if (
      !current.isFile() ||
      current.dev !== entry.dev ||
      current.ino !== entry.ino ||
      (await realpath(path)) !== path
    )
      throw new Error('SQLite baseline changed before reading')
    return await source.readFile('utf8')
  } finally {
    await source.close()
  }
}

/** Use independent read-only connections and store proof outside the fixture database. */
export function sqliteObserver(path: string, directory: string): DataObserver {
  return {
    id: policy.observer,
    async verify(context, receipt) {
      authorizeArea(context)
      const { owner } = context
      const operation = { phase: 'observation' } as const
      const baseline = await diagnose(
        directory,
        owner,
        operation,
        () => readBaseline(directory),
        'baseline-read-failed',
      )
      const takeSample = () =>
        diagnose(directory, owner, operation, () => sample(path, context, receipt), 'sample-failed')
      const first = await takeSample()
      const started = performance.now()
      // Allow for timer rounding; the reported duration still comes from a monotonic clock.
      await setTimeout(context.plan.stabilizationMs + 1)
      const last = await takeSample()
      const matchesControl = ({ control }: ReturnType<typeof sample>) =>
        JSON.stringify({ areaEmpty: true, control }) === baseline
      const evidence = 'evidence/observation-' + randomUUID() + '.json'
      const proof = {
        status: 'observed',
        stableForMs: Math.floor(performance.now() - started),
        quiescent: first.quiescent && last.quiescent,
        baselineRestored: first.areaRestored && last.areaRestored,
        controlsUnchanged: matchesControl(first) && matchesControl(last),
        evidence,
      } as const
      await diagnose(
        directory,
        owner,
        operation,
        () =>
          writeFile(
            join(directory, evidence),
            JSON.stringify({
              reservation: receipt.reservation,
              baseline: baselineReference,
              routines: policy.routines.map(({ id, revision }) => ({ id, revision })),
              ...proof,
              first,
              last,
            }),
            { flag: 'wx' },
          ),
        'evidence-write-failed',
      )
      return proof
    },
  }
}
