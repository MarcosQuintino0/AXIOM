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
    return [Date.parse(value), Date.parse(`${value.replace(' ', 'T')}Z`)].filter(
      (time) => !Number.isNaN(time),
    )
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

const clock = /(?<![\d:])\d{1,2}:\d\d(?::\d\d(?:[.,]\d+)?)?(?![\d:])/g
/** Time zones differ in quarters of an hour, so inside one of them the minutes are always the same. */
const quarter = 900
const turn = (value: number, around: number) => ((value % around) + around) % around

/** The time as seconds of the day, and how many seconds it may stand for. */
function readClock(text: string) {
  const [hours = 0, minutes = 0, seconds] = text
    .split(':')
    .map((it) => Number(it.replace(',', '.')))
  return { at: hours * 3600 + minutes * 60 + (seconds ?? 0), width: seconds === undefined ? 60 : 1 }
}
type Clock = ReturnType<typeof readClock>

/** Whether the time shown is one of this stretch of the run, in any time zone. */
function shows({ at, width }: Clock, from: number, to: number) {
  const gone = turn(at - (from - slack) / 1000, quarter)
  return gone <= (to - from + 2 * slack) / 1000 || quarter - gone < width
}

/** Two times of the same stretch of each run, no further apart than the two runs were. */
function sameStretch(one: Clock, two: Clock, { before, after }: Sides) {
  const gap = turn(one.at - two.at, 24 * 3600)
  const apart = Math.min(gap, 24 * 3600 - gap)
  const stretches = [
    [before.born, before.seeded, after.born, after.seeded],
    [before.started, before.ended, after.started, after.ended],
  ] as const
  return stretches.some(([from, to, otherFrom, otherTo]) => {
    const room = (Math.max(to, otherTo) - Math.min(from, otherFrom) + slack) / 1000
    return shows(one, from, to) && shows(two, otherFrom, otherTo) && apart <= room + one.width
  })
}

/** Whether two texts only differ by the time of their own run, as in `Created at 10:00:01`. */
export function sameButClock(old: unknown, now: unknown, sides: Sides) {
  if (typeof old !== 'string' || typeof now !== 'string') return false
  if (old.replaceAll(clock, '') !== now.replaceAll(clock, '')) return false
  const [ones, twos] = [old, now].map((text) => [...text.matchAll(clock)].map(([it]) => it))
  if (!ones?.length || ones.length !== twos?.length) return false
  return ones.every((one, at) => {
    const two = twos[at]!
    return one === two || sameStretch(readClock(one), readClock(two), sides)
  })
}
