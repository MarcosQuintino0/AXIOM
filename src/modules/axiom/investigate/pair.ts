/** The two versions of the product side by side, from the build to the last test. */
import type { Instance, Ran } from './bench.js'

/**
 * Do the same work on each item, a few at a time, and keep the order of the answers. After a failure
 * nothing else starts, and it only returns when what was running ended.
 */
export async function aFewAtOnce<Item, Answer>(
  items: readonly Item[],
  limit: number,
  work: (item: Item) => Promise<Answer>,
): Promise<Answer[]> {
  const answers: Answer[] = []
  const waiting = [...items.entries()]
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift())
      answers[next[0]] = await work(next[1])
  }
  const stop = (error: unknown) => {
    waiting.length = 0
    throw error
  }
  const ended = await Promise.allSettled(
    Array.from({ length: Math.max(1, limit) }, () => worker().catch(stop)),
  )
  const failed = ended.find((it) => it.status === 'rejected')
  if (failed) throw failed.reason
  return answers
}

/** It starts to build at once, so that the investigator reads and plans in the meantime. */
export class Pair {
  private readonly ready: Promise<void>

  constructor(
    private readonly after: Instance,
    private readonly before: Instance | undefined,
  ) {
    this.ready = this.raise()
    // The first test receives the failure. Nobody may ask for one.
    this.ready.catch(() => undefined)
  }

  private get versions() {
    return [this.after, this.before].filter((it) => it !== undefined)
  }

  private async raise() {
    const builds = this.versions.map((it) => it.build())
    try {
      await Promise.all(builds)
      await Promise.all(this.versions.map((it) => it.fill()))
    } catch (error) {
      // The other version may still be building, and closing makes it stop.
      await Promise.all(this.versions.map((it) => it.close()))
      await Promise.allSettled(builds)
      throw error
    }
  }

  /** Run one test in both versions, from the initial data. */
  async run(file: string, folder: string): Promise<[Ran, Ran | undefined]> {
    await this.ready
    return Promise.all([this.after.run(file, folder), this.before?.run(file, folder)])
  }

  async close() {
    await Promise.all(this.versions.map((it) => it.close()))
    await this.ready.catch(() => undefined)
  }
}
