/** What changed between the two versions in everything that a test received, and not only in what it checked. */
import { isRecord } from '../../../contracts/record.js'
import { type Codes, type Drawn, drawnIn, noDrawn, withoutCodes } from './codes.js'
import type { Step, Transcript } from './kit.js'
import {
  blur,
  drawnLines,
  isText,
  learn,
  type Noise,
  type Quiet,
  silence,
  textChanges,
} from './lines.js'
import { sameButClock, sameMoment, type Sides } from './moments.js'

export interface Difference {
  /** Number of the step in the delivered version, or `anterior-2` when it only exists in the previous one. */
  step: string
  label: string
  /** Something that existed before is gone or is refused now. It always comes first. */
  lost: string[]
  changed: string[]
}

const nowRefused = 'era aceito'
const nowAccepted = 'era recusado'
/** Whether the delivered version refuses an action that the previous one accepted. */
export const isClosed = ({ lost }: Pick<Difference, 'lost'>) =>
  lost[0]?.startsWith(nowRefused) === true
/** Whether the delivered version accepts an action that the previous one refused. */
export const isOpened = ({ changed }: Pick<Difference, 'changed'>) =>
  changed[0]?.startsWith(nowAccepted) === true
/** Whether the previous version already refused the action, so that only its message could leave. */
export const wasDenied = ({ changed }: Pick<Difference, 'changed'>) =>
  isOpened({ changed }) || changed.some((line) => /^status [45]\d\d /.test(line))

type Flat = Map<string, unknown>

/** Every value of an answer with its path. A list also counts its items, and a page its lines. */
function flatten(value: unknown, path = '', into: Flat = new Map()): Flat {
  if (Array.isArray(value)) {
    into.set(`${path}[]`, value.length)
    for (const [index, item] of value.entries()) flatten(item, `${path}[${index}]`, into)
  } else if (isRecord(value)) {
    if (!Object.keys(value).length) into.set(path, '{}')
    for (const [key, item] of Object.entries(value))
      flatten(item, path ? `${path}.${key}` : key, into)
  } else into.set(path, value)
  return into
}

const short = (value: unknown) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null)
  return text.length > 90 ? `${text.slice(0, 90)}…` : text
}
const family = (path: string) => path.replaceAll(/\[\d+\]/g, '[]')
/** Nothing for who reads it. A field that was filled and comes like this lost its content. */
const isEmpty = (value: unknown) => value === null || value === '' || value === '{}'
const refused = (step: Step) => (step.status ?? 0) >= 400

/** One line for each kind of field, so that a list of a hundred items does not repeat itself. */
class Lines {
  private readonly kinds = new Map<string, { text: string; more: number }>()
  add(kind: string, text: string) {
    const known = this.kinds.get(kind)
    if (known) known.more++
    else this.kinds.set(kind, { text, more: 0 })
  }
  list() {
    return [...this.kinds.values()].map(({ text, more }) =>
      more ? `${text} (e mais ${more} do mesmo tipo)` : text,
    )
  }
}

/** Whether only the part that changes by itself is different. */
function isNoise(path: string, { before, after }: Quiet) {
  const mask = before.masks.get(path)
  // What only the delivered version fixed in place is a change, and never noise.
  return mask !== undefined && mask === after.masks.get(path)
}

const sameOrClock = (old: unknown, now: unknown, sides: Sides) =>
  old === now || sameButClock(old, now, sides)

/** One field in both versions. */
interface Altered {
  path: string
  old: unknown
  now: unknown
}

/** Whether two values only differ by the moment of each run or by what changes by itself. */
function isSame({ path, old, now }: Altered, quiet: Quiet, sides: Sides) {
  const moment = sameMoment(old, now, sides)
  if (moment !== undefined) return moment
  const still = (value: unknown, { masks }: Noise) =>
    masks.get(path) ??
    (typeof value === 'string' ? withoutCodes(`${quiet.place} ${path}`, value, quiet.codes) : value)
  return (
    isNoise(path, quiet) || sameOrClock(still(old, quiet.before), still(now, quiet.after), sides)
  )
}

/** `a`, `a.b` and `a.b[2]` of `a.b[2].c`, from the outside in. */
const ancestors = (path: string) =>
  [...path.matchAll(/[.[]/g)].map(({ index }) => path.slice(0, index)).filter(Boolean)

/**
 * What only one side has, by the outermost part that the other one does not have. An item that left
 * a list is one piece of news, and not one for each of its thirty fields.
 */
function onlyIn(side: Flat, other: Flat) {
  const parents = new Set([...other.keys()].flatMap(ancestors))
  const whole = new Map<string, [string, unknown][]>()
  for (const [path, value] of side) {
    // Nothing that became something is told by what arrived.
    const filledLater = parents.has(path) && (value === null || value === '{}')
    if (other.has(path) || filledLater) continue
    const top = ancestors(path).find((it) => !parents.has(it)) ?? path
    whole.set(top, [...(whole.get(top) ?? []), [path, value]])
  }
  return whole
}

/** A few filled fields, enough to recognize what left or arrived. */
function portrait(top: string, fields: readonly [string, unknown][]) {
  const [first] = fields
  if (fields.length === 1 && first?.[0] === top) return short(first[1])
  const filled = fields.filter(([path, value]) => value && value !== '{}' && !path.endsWith('[]'))
  const named = filled.map(
    ([path, value]) => `${path.slice(top.length).replace(/^\./, '')} ${short(value)}`,
  )
  const more = fields.length - Math.min(named.length, 5)
  return named.slice(0, 5).join(', ') + (more > 0 ? ` e mais ${more} campos` : '')
}

/** Fields that both sides have with another value, except what changes by itself. */
const altered = (before: Flat, after: Flat, quiet: Quiet, sides: Sides) =>
  [...before].flatMap(([path, old]): Altered[] => {
    const field = { path, old, now: after.get(path) }
    const same = !after.has(path) || field.now === old
    return same || isSame(field, quiet, sides) ? [] : [field]
  })

/** What a field that both sides have lost, or nothing when it only has another value. */
function lossOf({ path, old, now }: Altered) {
  if (path.endsWith('[]') && Number(now) < Number(old))
    return `${path} tinha ${short(old)} e ficou com ${short(now)}`
  const emptied = isEmpty(now) && !isEmpty(old) && old !== false
  return emptied ? `${path || 'resposta'} ficou vazio (era ${short(old)})` : ''
}

function values(before: Flat, after: Flat, quiet: Quiet, sides: Sides) {
  const lost = new Lines()
  const changed = new Lines()
  for (const field of altered(before, after, quiet, sides)) {
    const { path, old, now } = field
    const gone = lossOf(field)
    if (gone) lost.add(family(path), gone)
    else changed.add(family(path), `${path || 'resposta'}: ${short(old)} → ${short(now)}`)
  }
  for (const [top, fields] of onlyIn(before, after))
    lost.add(`only ${family(top)}`, `${top || 'resposta'} sumiu (era ${portrait(top, fields)})`)
  for (const [top, fields] of onlyIn(after, before))
    changed.add(`only ${family(top)}`, `${top || 'resposta'} apareceu: ${portrait(top, fields)}`)
  return { lost: lost.list(), changed: changed.list() }
}

const headersOf = ({ headers }: Step): Flat =>
  new Map(Object.entries(headers ?? {}).map(([name, value]) => [`cabeçalho ${name}`, value]))
/** A text is compared by its lines, so here it only has the headers. An empty answer has no field. */
const valuesOf = (step: Step): Flat =>
  isText(step) || step.body === null || step.body === undefined
    ? headersOf(step)
    : new Map([...flatten(step.body), ...headersOf(step)])

function between(before: Step, after: Step, quiet: Quiet, sides: Sides) {
  if (refused(before) !== refused(after))
    return refused(after)
      ? {
          lost: [
            `${nowRefused} (${before.status}) e passou a ser recusado (${after.status}): ${short(after.body)}`,
          ],
          changed: [],
        }
      : {
          lost: [],
          changed: [`${nowAccepted} (${before.status}) e passou a ser aceito (${after.status})`],
        }
  const status = before.status === after.status ? [] : [`status ${before.status} → ${after.status}`]
  const texts = [before, after].filter(isText).length
  const shown = texts ? textChanges(before, after, quiet, sides) : { lost: [], changed: [] }
  const found = values(valuesOf(before), valuesOf(after), quiet, sides)
  // "Nothing changed" comes without a body on purpose: whoever asked already has the content.
  if (after.status === 304) return { lost: [], changed: [...status, ...found.changed] }
  return {
    lost: [...shown.lost, ...found.lost],
    changed: [...status, ...shown.changed, ...found.changed],
  }
}

interface Pair {
  after: Step
  before: Step | undefined
}
function matchBy(key: (step: Step) => string, before: readonly Step[], after: readonly Step[]) {
  const waiting = new Map<string, Step[]>()
  for (const step of before) waiting.set(key(step), [...(waiting.get(key(step)) ?? []), step])
  const both = after.map((step): Pair => ({ after: step, before: waiting.get(key(step))?.shift() }))
  return { both, alone: [...waiting.values()].flat() }
}
const exact = ({ kind, label, who }: Step) => `${kind} ${label} ${who}`
/** An address without the identifiers that the product draws. */
export const withoutIds = (address: string) =>
  address.replaceAll(
    /(?<=[/=])(?:\d+|[\da-f]{8}-[\da-f-]{27}|[\w-]*\d[\w-]{11,})(?=[/?&\s]|$)/gi,
    '#',
  )
/** An address with an identifier that the product drew is the same action in both versions. */
const loose = (step: Step) => withoutIds(exact(step))

/** The same action in the two versions, even when one of them took another path. */
function pairs(before: readonly Step[], after: readonly Step[]) {
  const first = matchBy(exact, before, after)
  const open = first.both.filter((pair) => !pair.before).map((pair) => pair.after)
  const second = matchBy(loose, first.alone, open)
  const found = new Map(second.both.map((pair) => [pair.after, pair.before]))
  const both = first.both.map((pair) => ({ ...pair, before: pair.before ?? found.get(pair.after) }))
  return { both, alone: second.alone }
}

/** What changes by itself, by the number of the step. */
type Noises = ReadonlyMap<number, Noise>

/** Values that change by themselves, learned from two runs of the same version. */
export function noiseOf(first: Transcript, second: Transcript): Noises {
  const noisy = new Map<number, Noise>()
  // The first list of a pair is the one that the comparison between versions will read.
  for (const { after: again, before: step } of pairs(first.steps, second.steps).both) {
    if (!step) continue
    const { masks, unordered } = isText(step) && isText(again) ? learn(step, again) : silence
    const [one, two] = [valuesOf(step), valuesOf(again)]
    const varied = [...one]
      .filter(([path, value]) => two.get(path) !== value)
      .map(([path, value]): [string, string] => {
        const other = two.get(path)
        const texts = typeof value === 'string' && typeof other === 'string'
        return [path, texts ? blur(value, other).text : '…']
      })
    noisy.set(step.n, { masks: new Map([...masks, ...varied]), unordered })
  }
  return noisy
}

/** Where a code is. The name that a test gives to a picture or to a printed value says nothing. */
const placeOf = (step: Step) => (step.kind === 'pedido' ? withoutIds(step.label) : step.kind)

/** What the two runs of one version say about the codes of each step. */
function drawnBy([first, second]: Twice): Drawn[] {
  return pairs(first.steps, second.steps).both.flatMap(({ after: again, before: step }) => {
    if (!step) return []
    const place = placeOf(step)
    const lines = isText(step) && isText(again) ? drawnLines(place, step, again) : noDrawn
    return [drawnIn(place, valuesOf(step), valuesOf(again)), lines]
  })
}

/** Two runs of one version. */
export type Twice = readonly [Transcript, Transcript]
/** Codes that both versions draw again at each run, which in only one would be a change, and the ones that stay. */
export function codesOf(before: Twice, after: Twice) {
  const [old, now] = [drawnBy(before), drawnBy(after)]
  const kept = new Set([...old, ...now].flatMap((it) => it.kept))
  const both = new Set(old.flatMap(({ changed }) => changed))
  const found = now.flatMap(({ changed }) => changed)
  return { drawn: [...new Set(found)].filter((key) => both.has(key) && !kept.has(key)), kept }
}

interface Quieter {
  before: Noises
  after: Noises
  codes?: Codes
}
const quietRuns: Quieter = { before: new Map(), after: new Map() }

/** What happened to a field, without its name: `1 → 2`, `sumiu (era 1)`. */
const event = (line: string) =>
  /(?:: | (?=sumiu \(|ficou vazio \(|tinha |apareceu: ))(.*)$/s.exec(line)?.[1] ?? line

/** Two fields may go from `false` to `true` without being the same news. */
const common = /^(?:true|false|null) → (?:true|false|null)$/

/** A value that the test printed usually repeats an answer, and the same news is told once. */
function withoutEchoes(all: readonly (Difference & Pick<Step, 'kind'>)[]) {
  const news = ({ lost, changed }: Difference) => [...lost, ...changed].map(event)
  const answers = all.filter(({ kind }) => kind !== 'valor').flatMap(news)
  const told = new Set(answers.filter((line) => !common.test(line)))
  return all.filter((it) => it.kind !== 'valor' || news(it).some((line) => !told.has(line)))
}

/** Everything that differs, with what is gone first. */
export function differences(
  before: Transcript,
  after: Transcript,
  noise: Quieter = quietRuns,
): Difference[] {
  const { both, alone } = pairs(before.steps, after.steps)
  const found = both.map((pair): Difference & Pick<Step, 'kind'> => {
    const { n, label: name, kind } = pair.after
    const step = String(n)
    const label = kind === 'pedido' ? name : `${kind} ${name}`
    if (!pair.before)
      return { step, kind, label, lost: [], changed: ['só aconteceu na versão entregue'] }
    const quiet = {
      before: noise.before.get(pair.before.n) ?? silence,
      after: noise.after.get(n) ?? silence,
      codes: noise.codes ?? new Set(),
      place: placeOf(pair.after),
    }
    return { step, kind, label, ...between(pair.before, pair.after, quiet, { before, after }) }
  })
  // The test took another path because of an earlier answer, which already tells what is gone.
  const gone = alone.map(({ n, kind, label }) => {
    return {
      step: `anterior-${n}`,
      kind,
      label,
      lost: [],
      changed: ['só aconteceu na versão anterior'],
    }
  })
  const all = [...found, ...gone].filter(({ lost, changed }) => lost.length + changed.length)
  return withoutEchoes(all)
    .map(({ step, label, lost, changed }) => ({ step, label, lost, changed }))
    .toSorted((one, two) => Number(two.lost.length > 0) - Number(one.lost.length > 0))
}
