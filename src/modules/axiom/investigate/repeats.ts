/** What runs a second time in both versions, and only when the first run is not enough to tell. */
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { Ran } from './bench.js'
import { codesOf, type Difference, differences, noiseOf } from './compare.js'
import { aFewAtOnce, type Pair } from './pair.js'
import type { Opinion } from './plan.js'
import { failedIn, type Results, type TestResult } from './review.js'

/** What happened each time that the test looked at one thing. */
const passedIn = (ran: Ran | undefined, check: string) =>
  ran?.checks.filter(({ name }) => name === check).map(({ passed }) => passed)

/** One run of the delivered version and one of the previous version. */
type Runs = readonly [after: Ran, before: Ran | undefined]
type Runner = Pick<Pair, 'run'>

export class Repeats {
  /** Codes that the product draws, learned once and not in every test. */
  private readonly codes = new Set<string>()
  private readonly seconds = new Map<string, Runs>()

  constructor(
    /** How many tests may run at the same time. */
    private readonly together: number,
  ) {}

  /** Another delivery may draw other codes, and nothing that ran before proves it. */
  clear() {
    this.codes.clear()
    this.seconds.clear()
  }

  /** Both versions run again, because a value that changes by itself is not a difference. */
  async compare(pair: Runner, file: string, [after, before]: Runs): Promise<Difference[]> {
    this.seconds.delete(file)
    // A test that stopped in both versions is going to be corrected and to run again.
    if (!before || (before.error && after.error)) return []
    const { codes } = this
    const quiet = { before: new Map(), after: new Map(), codes }
    if (!differences(before, after, quiet).length) return []
    const [newAgain, oldAgain] = await pair.run(file, dirname(file))
    this.seconds.set(file, [newAgain, oldAgain])
    if (!oldAgain) return []
    for (const code of codesOf([before, oldAgain], [after, newAgain])) codes.add(code)
    return differences(before, after, {
      before: noiseOf(before, oldAgain),
      after: noiseOf(after, newAgain),
      codes,
    })
  }

  /** A defect only counts when both versions behave the same way again from the initial data. */
  async confirm(
    pair: Runner,
    { defects }: Pick<Opinion, 'defects'>,
    results: Results,
    { fileOf, onProgress }: { fileOf: (id: string) => string; onProgress: (text: string) => void },
  ): Promise<string[]> {
    const shown = defects.flatMap(({ title, proofs }) =>
      failedIn({ proofs }, results).map(({ result, check }) => ({
        title,
        result,
        name: check.name,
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
    const other = shown.filter(({ result, name }) => {
      const again = this.seconds.get(fileOf(result.id)) ?? []
      const then = [result.after, result.before]
      return !isDeepStrictEqual(
        [...again].map((ran) => passedIn(ran, name)),
        then.map((ran) => passedIn(ran, name)),
      )
    })
    const texts = other.map(
      ({ title, name }) =>
        `"${title}": na repetição, "${name}" deu outro resultado. Ele não é estável: ache a condição que o causa`,
    )
    return [...new Set(texts)]
  }
}
