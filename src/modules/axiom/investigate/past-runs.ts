/** What already failed in this delivery. A later run may hide it, so the opinion has to explain it. */
import type { Check } from './kit.js'
import { failures, named, type TestResult } from './review.js'

function more<Item>(map: Map<string, Item[]>, id: string, items: readonly Item[]) {
  if (items.length) map.set(id, [...(map.get(id) ?? []), ...items])
}

/** The last run of each test and what the earlier ones showed. */
export class PastRuns {
  /** Checks that failed in the delivered version, in each earlier run. */
  readonly failed = new Map<string, Check[]>()
  /** What failed or stopped and then passed with the same file, which is how a race shows itself. */
  readonly unstable = new Map<string, string[]>()
  private readonly last = new Map<string, { text: string; result: TestResult }>()

  /** One more run, with the text of everything that ran. */
  add(result: TestResult, text: string) {
    const { id, after } = result
    const last = this.last.get(id)
    this.last.set(id, { text, result })
    if (!last) return
    const before = failures(last.result)
    more(this.failed, id, before)
    if (last.text !== text || after.error) return
    const cured = before.filter(({ name }) => named(after, name).every(({ passed }) => passed))
    const stopped = last.result.after.error.slice(0, 200)
    more(this.unstable, id, [
      ...new Set(cured.map(({ name }) => `"${name}" falhou`)),
      ...(stopped ? [`o teste parou (${stopped})`] : []),
    ])
  }

  /** What passed in one of two runs of the same file and failed in the other. */
  swung(id: string, names: readonly string[]) {
    const known = this.unstable.get(id) ?? []
    const texts = names.map((name) => `"${name}" falhou em uma de duas corridas`)
    more(
      this.unstable,
      id,
      texts.filter((text) => !known.includes(text)),
    )
  }

  /** The versions start again. What failed in the same delivery still waits for its test. */
  restart(sameDelivery: boolean) {
    if (sameDelivery)
      for (const [id, { result }] of this.last) more(this.failed, id, failures(result))
    else for (const map of [this.failed, this.unstable, this.last]) map.clear()
  }
}
