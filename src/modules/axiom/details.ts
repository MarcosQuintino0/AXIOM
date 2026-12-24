import type { GitHub, RunDetail } from './github.js'
import type { Pipeline } from './sources.js'

const fresh = 8000
const parallel = 6
const ended = new Set(['success', 'failed', 'canceled', 'skipped', 'manual'])
const keyOf = (run: Pipeline) => `${run.project}#${run.id}#${run.updated}`

/** Whether the pipeline can still change. */
export const isOpen = (run: Pipeline) => !ended.has(run.status)

type Reader = (run: Pipeline) => Promise<RunDetail>

/** Jobs, tests and logs already read. A finished run is read only once. */
export class Details {
  private readonly kept = new Map<string, RunDetail>()
  private readonly times = new Map<string, number>()
  private readonly logs = new Map<string, string>()
  private readonly queue: Pipeline[] = []
  private working = 0
  constructor(
    private readonly github: GitHub,
    private readonly reader: Reader = (run) => github.detail(run.project, run.id, !isOpen(run)),
  ) {}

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
    const age = Date.now() - (this.times.get(key) ?? 0)
    if (this.kept.has(key) && (!isOpen(run) || age < fresh)) return
    this.times.set(key, Date.now())
    const detail = await this.reader(run)
    if (detail.gap && !detail.jobs.length) this.times.delete(key)
    this.kept.set(key, detail)
  }
  async readLog(project: string, job: number) {
    if (this.logs.has(String(job))) return
    const text = await this.github.log(project, job).catch(() => undefined)
    if (text !== undefined) this.logs.set(String(job), text)
  }
  /** Read many runs without making the page wait. */
  request(runs: Pipeline[]) {
    const waiting = new Set(this.queue.map(keyOf))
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
