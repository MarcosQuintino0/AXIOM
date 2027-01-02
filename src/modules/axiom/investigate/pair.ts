/** The two versions of the product side by side, from the build to the last test. */
import { readFileSync } from 'node:fs'

import { ended, type Instance, type Old, type Ran, Unopened } from './bench.js'
import { remove } from './copies.js'
import type { Step } from './kit.js'
import { type Setup, setupOf } from './recipe.js'
import { leavesOld } from './test-files.js'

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

/** Open the versions after the build, and close them if one does not work. */
async function raise(versions: readonly Instance[], built: Promise<unknown>) {
  try {
    await built
    await Promise.all(versions.map((it) => it.fill()))
  } catch (error) {
    await Promise.all(versions.map((it) => it.close()))
    throw error
  }
}

interface Raised {
  versions: readonly [Instance, Instance | undefined]
  ready: Promise<void>
}
const present = ([after, before]: Raised['versions']) => (before ? [after, before] : [after])

/** Both answers, only after both ended, or else one version would still be writing in the next test. */
async function together<One, Two>(one: Promise<One>, two: Promise<Two>): Promise<[One, Two]> {
  await Promise.allSettled([one, two])
  return Promise.all([one, two])
}

const openedCheck = 'o sistema abre com os dados da versão anterior'

/** An update that does not open what was there is a defect, and it happens before any step. */
function opening({ steps, ...old }: Old, problem = ''): Ran {
  const check = {
    name: openedCheck,
    got: problem ? 'não abriu' : 'abriu',
    wanted: 'abriu',
    passed: !problem,
    rule: 'Depois de uma atualização, o sistema abre com os dados que já existiam',
    after: steps.length,
  }
  const done = steps.map((it): Step => ({ ...it, old: true }))
  const said: Step[] = problem
    ? [{ n: steps.length + 1, kind: 'valor', label: 'ao abrir', who: '', body: problem }]
    : []
  return { ...old, steps: [...done, ...said], checks: [check] }
}

/** Both versions open what the previous one left, as after an update of the product. */
async function runFromOld([after, before]: Raised['versions'], file: string, folder: string) {
  if (!before) throw new Error('`antes` precisa da versão anterior. Suba as duas com `ambiente`.')
  const old = await before.prepare(file, folder)
  try {
    if (old.error) return [old, old] as const
    const delivered = after.run(file, folder, old).catch((error: unknown) => {
      if (error instanceof Unopened) return error
      throw error
    })
    const [newer, older] = await together(delivered, before.run(file, folder, old))
    if (!(newer instanceof Unopened)) return [newer, older] as const
    return [opening(old, newer.message), opening(old)] as const
  } finally {
    await remove(old.data).catch(() => undefined)
  }
}

/** It starts to build at once, so that the investigator reads in the meantime. */
export class Pair {
  private readonly built: Promise<unknown>
  private readonly usual: Raised
  /** Other setups of the recipe, each one opened by the first test that asks for it. */
  private readonly others = new Map<string, Raised>()
  private closed = false

  constructor(
    after: Instance,
    before: Instance | undefined,
    private readonly setups: Readonly<Record<string, Setup>> = {},
  ) {
    const versions = [after, before] as const
    const builds = present(versions).map((it) => it.build())
    this.built = Promise.all(builds).catch(async (error: unknown) => {
      // The other version may still be building, and closing makes it stop.
      await Promise.all(present(versions).map((it) => it.close()))
      await Promise.allSettled(builds)
      throw error
    })
    this.usual = this.open(versions)
  }

  private open(versions: Raised['versions']): Raised {
    const ready = raise(present(versions), this.built)
    // The first test receives the failure. Nobody may ask for one.
    ready.catch(() => undefined)
    return { versions, ready }
  }

  private inSetup(name: string): Raised {
    if (!name) return this.usual
    const setup = this.setups[name]
    const names = Object.keys(this.setups).join(', ') || 'nenhuma'
    if (!setup) throw new Error(`A receita não tem a configuração "${name}". Existem: ${names}.`)
    const known = this.others.get(name)
    if (known) return known
    const [after, before] = this.usual.versions
    const opened = this.open([after.inSetup(setup), before?.inSetup(setup)])
    this.others.set(name, opened)
    return opened
  }

  /** Run one test in both versions, from the initial data and in the setup that it asks for. */
  async run(file: string, folder: string): Promise<readonly [Ran, Ran | undefined]> {
    this.stillOpen()
    const source = readFileSync(file, 'utf8')
    const { versions, ready } = this.inSetup(setupOf(source))
    await ready
    this.stillOpen()
    if (leavesOld(source)) return runFromOld(versions, file, folder)
    const [after, before] = versions
    return together(
      after.run(file, folder),
      before?.run(file, folder) ?? Promise.resolve(undefined),
    )
  }

  /** Who was waiting to run must not open anything after the end. */
  private stillOpen() {
    if (this.closed) throw new Error(ended)
  }

  async close() {
    this.closed = true
    const all = [this.usual, ...this.others.values()]
    await Promise.all(all.flatMap(({ versions }) => present(versions).map((it) => it.close())))
    await Promise.allSettled(all.map(({ ready }) => ready))
  }
}
