/** Dates of two runs that did not happen in the same second. */
import type { Transcript } from './kit.js'

type Moments = Pick<Transcript, 'born' | 'seeded' | 'started' | 'ended'>
export interface Sides {
  before: Moments
  after: Moments
}

const dated = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/
const slack = 2000
const near = 400 * 24 * 3600_000

/** The moments that a value may mean, or nothing when it is not a date with time. */
function instants(value: unknown, { started }: Moments): number[] {
  // A date without a zone may be local or universal.
  if (typeof value === 'string' && dated.test(value))
    return [Date.parse(value), Date.parse(`${value.replace(' ', 'T')}Z`)]
  if (typeof value !== 'number') return []
  // Many products answer with the seconds or the milliseconds since 1970.
  return [value, value * 1000].filter((time) => Math.abs(time - started) < near)
}

/** Written with the initial data or during the test. */
function phase(times: readonly number[], { born, seeded, started, ended }: Moments) {
  const within = (from: number, to: number) =>
    times.some((time) => time >= from - slack && time <= to + slack)
  if (within(started, ended)) return 'test'
  return within(born, seeded) ? 'data' : undefined
}

/**
 * Whether two dates mean the same moment of their own run, or undefined when one of them is not a
 * date. A deadline is compared by how far it is, so ten minutes that became two are a change.
 */
export function sameMoment(old: unknown, now: unknown, { before, after }: Sides) {
  const [one, two] = [instants(old, before), instants(now, after)]
  if (!one.length || !two.length) return undefined
  const found = phase(one, before)
  if (found && found === phase(two, after)) return true
  const spent = Math.max(before.ended - before.started, after.ended - after.started)
  const seeding = Math.max(before.seeded - before.born, after.seeded - after.born)
  const far = (from: 'started' | 'born', room: number) =>
    one.some((time, at) => {
      const other = (two[at] ?? Number.NaN) - after[from]
      return Math.abs(time - before[from] - other) <= room + slack
    })
  return far('started', spent) || far('born', seeding)
}
