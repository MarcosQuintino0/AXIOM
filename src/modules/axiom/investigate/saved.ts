/*
 * Tests kept between investigations. A note says where, how and what to look at. It has no field
 * for a result, because a test that passed once must never excuse anyone from running it again.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import type { Change } from './changes.js'
import type { Transcript } from './kit.js'
import { copyTest } from './test-files.js'
import { rank, roots } from './words.js'

export interface SavedTest {
  id: string
  title: string
  /** Changed files of the delivery where the test was born. */
  files: string[]
  /** Actions that really ran, such as `PUT /tasks/bulk`. */
  steps: string[]
  /** What to look at, with the rule when there was one. */
  watch: string[]
  savedAt: string
}

const list = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

function decode(value: unknown): SavedTest | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string') return
  return {
    id: value.id,
    title: value.title,
    files: list(value.files),
    steps: list(value.steps),
    watch: list(value.watch),
    savedAt: typeof value.savedAt === 'string' ? value.savedAt : '',
  }
}

/** What a delivery changed by itself, without its tests and what a program generated. */
const ownFiles = (changes: readonly Change[]) =>
  changes.filter((it) => !it.test && !it.generated).map(({ file }) => file)

/** Saved tests of one product, each one in a folder with the note and the file. */
export class SavedTests {
  constructor(private readonly folder: string) {}

  list(): SavedTest[] {
    if (!existsSync(this.folder)) return []
    return readdirSync(this.folder)
      .map((name) => join(this.folder, name, 'nota.json'))
      .filter(existsSync)
      .map((file) => decode(JSON.parse(readFileSync(file, 'utf8'))))
      .filter((note) => note !== undefined)
  }

  fileOf(id: string) {
    return join(this.folder, id, 'teste.mjs')
  }

  /** Keep what ran. The same steps and checks replace the older note. */
  keep(file: string, title: string, ran: Transcript, changes: readonly Change[]) {
    const steps = [...new Set(ran.steps.map(({ label }) => label.replaceAll(/\d+/g, 'N')))]
    const watch = [
      ...new Set(ran.checks.map(({ name, rule }) => (rule ? `${name} (regra: ${rule})` : name))),
    ]
    const key = JSON.stringify([steps, ran.checks.map(({ name }) => name)])
    const id = createHash('sha256').update(key).digest('hex').slice(0, 10)
    // A test that is kept again also belongs to what this delivery changed.
    const known = this.list().find((it) => it.id === id)?.files ?? []
    const files = [...new Set([...known, ...ownFiles(changes)])]
    const note: SavedTest = { id, title, files, steps, watch, savedAt: new Date().toISOString() }
    copyTest(file, join(this.folder, id), 'teste.mjs')
    writeFileSync(join(this.folder, id, 'nota.json'), JSON.stringify(note, undefined, 2))
    return id
  }

  /** Tests born in the same files, or that do the same actions and speak of the same subject. */
  related(changes: readonly Change[], subject: string): SavedTest[] {
    const all = this.list()
    const touched = new Set(ownFiles(changes))
    const wanted = new Map(roots(subject).map((root) => [root, 1]))
    const texts = all.map(({ title, steps, watch }) => [title, ...steps, ...watch].join('\n'))
    const order = rank(texts, wanted)
    const best = order[0]?.score ?? 0
    const near = new Set(order.filter(({ score }) => score >= best * 0.5).map(({ index }) => index))
    return all.filter((note, index) => near.has(index) || note.files.some((it) => touched.has(it)))
  }
}
