import type { GitHub, RunDetail } from './github.js'
import type { Pipeline } from './sources.js'

const fresh = 8000
const parallel = 6
const ended = new Set(['success', 'failed', 'canceled', 'skipped', 'manual'])
const keyOf = (run: Pipeline) =>
  `${run.project}#${run.id}#${run.updated}#${run.attempt ?? ''}#${run.sha}`

/** Whether the pipeline can still change. */
export const isOpen = (run: Pipeline) => !ended.has(run.status)

/** Where jobs, tests and logs come from. */
export type DetailSource = Pick<GitHub, 'detail' | 'log'>

/** Jobs, tests and logs already read. A finished run is read only once. */
export class Details {
  private readonly kept = new Map<string, RunDetail>()
  private readonly times = new Map<string, number>()
  private readonly logs = new Map<string, string>()
  /** Readings in progress, so that no run is read twice at the same time. */
  private readonly reading = new Map<string, Promise<void>>()
  private readonly queue: Pipeline[] = []
  private working = 0
  constructor(private readonly source: DetailSource) {}

  /** What is known now, without any request. */
  get(run: Pipeline): RunDetail | undefined {
    return this.kept.get(isOpen(run) ? `${run.project}#${run.id}` : keyOf(run))
  }
  log(job: number) {
    return this.logs.get(String(job))
  }
  get loading() {
    return this.working + this.queue.length > 0
  }
  async read(run: Pipeline) {
    const key = isOpen(run) ? `${run.project}#${run.id}` : keyOf(run)
    const known = this.kept.get(key)
    const failed = known?.gap && !known.jobs.length
    const recent = Date.now() - (this.times.get(key) ?? 0) < fresh
    if (known && (isOpen(run) ? recent : !failed)) return
    const reading = this.reading.get(key) ?? this.load(key, run)
    this.reading.set(key, reading)
    await reading.finally(() => this.reading.delete(key))
  }
  private async load(key: string, run: Pipeline) {
    this.kept.set(key, await this.source.detail(run.project, run.id, !isOpen(run), run.attempt))
    this.times.set(key, Date.now())
  }
  async readLog(project: string, job: number) {
    if (this.logs.has(String(job))) return
    const text = await this.source.log(project, job).catch(() => undefined)
    if (text !== undefined) this.logs.set(String(job), text)
  }
  /** Read many runs without making the page wait. */
  request(runs: Pipeline[]) {
    const waiting = new Set([...this.queue.map(keyOf), ...this.reading.keys()])
    this.queue.push(
      ...runs.filter((run) => !isOpen(run) && !this.get(run) && !waiting.has(keyOf(run))),
    )
    while (this.working < parallel && this.queue.length) void this.work()
  }
  private async work() {
    this.working++
    try {
      for (let run = this.queue.shift(); run; run = this.queue.shift()) await this.read(run)
    } finally {
      this.working--
    }
  }
}
