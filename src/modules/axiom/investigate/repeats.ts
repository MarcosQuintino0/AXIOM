/** What runs a second time in both versions, and only when the first run is not enough to tell. */
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import { codesOf, type Difference, differences, noiseOf } from './compare.js'
import type { Check } from './kit.js'
import type { Opinion } from './opinion.js'
import { aFewAtOnce, type Pair } from './pair.js'
import { failedIn, named, type Origin, type Results, type TestResult } from './review.js'

/** What happened each time that the test looked at one thing. */
const passedIn = (ran: Ran | undefined, check: string) =>
  ran?.checks.filter(({ name }) => name === check).map(({ passed }) => passed) ?? []

/** One run of the delivered version and one of the previous version. */
type Runs = readonly [after: Ran, before: Ran | undefined]
type Runner = Pick<Pair, 'run'>

/**
 * What the repetition says of one failure, or nothing when it is the same in all the runs. What only
 * happens sometimes may have passed by luck, so one pass proves no regression, and a loop of tries
 * that also fails before is not called new by the tries that happened to pass there.
 */
function repeatedOrigin(
  check: Check,
  [now, old]: Runs,
  [again, oldAgain]: Runs,
): Origin | undefined {
  const at = named(now, check.name).indexOf(check)
  const look = (ran: Ran | undefined) => passedIn(ran, check.name)
  const [second, before, beforeAgain] = [look(again), look(old), look(oldAgain)]
  const failedBefore = [...before, ...beforeAgain].includes(false)
  // A previous version that never failed, and that may have stopped once, proves no old defect.
  const changed = failedBefore ? 'mudou' : 'indeterminada'
  const oldVaries = !isDeepStrictEqual(before, beforeAgain)
  if (second[at] !== false) return failedBefore && (oldVaries || !before[at]) ? 'antes' : changed
  if (before[at] !== beforeAgain[at]) return changed
  const byChance = before[at] && failedBefore && !isDeepStrictEqual(look(now), second)
  return byChance ? changed : undefined
}

/** The same stop in both versions is a mistake of the test, which is going to be corrected and run again. */
export const stoppedAlike = (after: Ran, before: Ran) =>
  after.error !== '' && after.error === before.error

export class Repeats {
  /** Codes that the product draws, learned once and not in every test. */
  private readonly codes = new Set<string>()
  private readonly seconds = new Map<string, Runs>()
  private news: string[] = []

  constructor(
    /** How many tests may run at the same time. */
    private readonly together: number,
  ) {}

  /** Another delivery may draw other codes, and nothing that ran before proves it. */
  clear() {
    this.codes.clear()
    this.seconds.clear()
  }

  /** The codes learned since the last time, because a wrong record in their place would not show. */
  learned() {
    const [shown, more] = [this.news.slice(0, 8), this.news.length - 8]
    this.news = []
    if (!shown.length) return ''
    return `\n\nO produto sorteia estes códigos a cada corrida, então eles não contam como diferença. Se importa qual registro aparece, confira com \`ver\`:\n${shown.map((it) => `  ${it.slice(0, 160)}`).join('\n')}${more > 0 ? `\n  e mais ${more}` : ''}`
  }

  /** Checks that passed in one of the two runs of the delivered version and failed in the other. */
  swung(file: string, { checks }: Ran): string[] {
    const again = this.seconds.get(file)?.[0]
    if (!again || again.error) return []
    // The number of times may change with the data, so what counts is whether all of them passed.
    const good = (all: Ran['checks'], name: string) =>
      all.filter((it) => it.name === name).every(({ passed }) => passed)
    return [...new Set(again.checks.map(({ name }) => name))].filter(
      (name) =>
        checks.some((it) => it.name === name) && good(again.checks, name) !== good(checks, name),
    )
  }

  /** Both versions run again, because a value that changes by itself is not a difference. */
  async compare(pair: Runner, file: string, [after, before]: Runs): Promise<Difference[]> {
    this.seconds.delete(file)
    if (!before || stoppedAlike(after, before)) return []
    const { codes } = this
    const quiet = { before: new Map(), after: new Map(), codes }
    if (!differences(before, after, quiet).length) return []
    const [newAgain, oldAgain] = await pair.run(file, dirname(file))
    this.seconds.set(file, [newAgain, oldAgain])
    if (!oldAgain) return []
    const { drawn, kept } = codesOf([before, oldAgain], [after, newAgain])
    for (const code of kept) codes.delete(code)
    for (const code of drawn) {
      if (!codes.has(code)) this.news.push(code)
      codes.add(code)
    }
    return differences(before, after, {
      before: noiseOf(before, oldAgain),
      after: noiseOf(after, newAgain),
      codes,
    })
  }

  /** A defect only counts when both versions behave the same way again from the initial data. */
  async confirm(
    pair: Runner,
    { defects, explanations }: Pick<Opinion, 'defects' | 'explanations'>,
    results: Results,
    { fileOf, onProgress }: { fileOf: (id: string) => string; onProgress: (text: string) => void },
  ): Promise<string[]> {
    const shown = defects.flatMap(({ title, proofs }) =>
      failedIn({ proofs }, results).map(({ result, check }) => ({
        title,
        result,
        check,
      })),
    )
    const repeat = async (result: TestResult) => {
      const file = fileOf(result.id)
      if (this.seconds.has(file)) return
      onProgress(`Repetindo a prova: ${result.title}`)
      this.seconds.set(file, await pair.run(file, join(dirname(file), 'repeticao')))
    }
    const used = [...new Set(shown.map(({ result }) => result))]
    await aFewAtOnce(used, this.together, repeat)
    const texts = shown.flatMap(({ title, result, check }) => {
      const { id, after, before } = result
      const runs = this.seconds.get(fileOf(id))
      const origin = runs && repeatedOrigin(check, [after, before], runs)
      if (!origin) return []
      result.unsteady ??= new Map()
      result.unsteady.set(check, origin)
      if (explanations[`instavel ${id}`]) return []
      return `"${title}": na repetição, "${check.name}" deu outro resultado. Ache a condição que o causa. Se o defeito só acontece às vezes, como em ações ao mesmo tempo, diga quando em "explicacoes", na chave "instavel ${id}"`
    })
    return [...new Set(texts)]
  }
}
