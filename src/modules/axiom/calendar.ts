/** Thirty local days of one automation, from what was really read. */
import { statusOf } from './design/status.js'
import { type Automation, type Pipeline, runDate } from './health.js'
import { fullReading } from './sources.js'

export const calendarDays = 30

/** `none` is a day without runs. `unread` is a day about which nothing is known. */
export type DayState = 'pass' | 'fail' | 'run' | 'other' | 'none' | 'unread'

export interface Day {
  /** Local date, such as `2026-12-25`. */
  key: string
  date: Date
  state: DayState
  /** Newest first. */
  runs: Pipeline[]
}

const two = (value: number) => String(value).padStart(2, '0')

/** Local date of a moment. An unreadable moment has no day. */
export function dayKey(moment: Date | string) {
  const date = typeof moment === 'string' ? new Date(moment) : moment
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

const states: Partial<Record<string, DayState>> = { pass: 'pass', fail: 'fail', run: 'run' }
const stateOf = (run: Pipeline): DayState =>
  states[statusOf('pipeline', run.status).tone] ?? 'other'

/** First day that was completely read. Before it, a day without runs proves nothing. */
function readSince({ runs }: Automation) {
  if (!runs.length) return '9999'
  if (runs.length < fullReading) return ''
  return runs
    .map((run) => dayKey(runDate(run)))
    .filter(Boolean)
    .reduce((oldest, key) => (key < oldest ? key : oldest), '9999')
}

const byDate = (a: Pipeline, b: Pipeline) =>
  Date.parse(runDate(b)) - Date.parse(runDate(a)) || b.id - a.id

/** The days until today, oldest first. The newest run of a day gives its state. */
export function daysOf(item: Automation, now = new Date()): Day[] {
  const since = readSince(item)
  const groups = Map.groupBy(item.runs, (run) => dayKey(runDate(run)))
  return Array.from({ length: calendarDays }, (_, position) => {
    const back = calendarDays - 1 - position
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)
    const key = dayKey(date)
    const runs = (groups.get(key) ?? []).toSorted(byDate)
    const [newest] = runs
    const empty = key < since ? 'unread' : 'none'
    return { key, date, runs, state: newest ? stateOf(newest) : empty }
  })
}

const names = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
/** Such as "quinta-feira, 25 de dezembro". */
export const dayName = (date: Date) => names.format(date)

export const dayWords: Record<DayState, string> = {
  pass: 'passou',
  fail: 'falhou',
  run: 'em execução',
  other: 'sem resultado',
  none: 'nenhuma execução',
  unread: 'sem leitura',
}
