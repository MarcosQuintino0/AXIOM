import { isRecord, redact, safeLabel } from '../../context/safety.js'
import { type Command, run } from './command.js'
import { colours, readReport, type TestResult } from './junit.js'
import type { Pipeline } from './sources.js'
import { readZipped } from './unzip.js'

interface Step {
  name: string
  status: string
}
export interface Job {
  id: number
  name: string
  status: string
  started: string
  ended: string
  steps: Step[]
}
export interface RunDetail {
  jobs: Job[]
  /** Undefined when the pipeline published no report. It never means that everything passed. */
  tests: TestResult[] | undefined
  /** Why the tests or jobs could not be read. */
  gap: string
}

const conclusions: Record<string, string> = {
  success: 'success',
  failure: 'failed',
  timed_out: 'failed',
  startup_failure: 'failed',
  cancelled: 'canceled',
  skipped: 'skipped',
  neutral: 'skipped',
  action_required: 'manual',
}
/** GitHub words translated to the vocabulary that the panel already uses for pipelines. */
function statusOfRun(status: unknown, conclusion: unknown) {
  if (status === 'completed') return conclusions[String(conclusion)] ?? 'skipped'
  return status === 'in_progress' ? 'running' : 'pending'
}
const date = (value: unknown) =>
  typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value)) ? value : ''
const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

function pipeline(entry: unknown, project: string): Pipeline | undefined {
  if (!isRecord(entry) || !whole(entry.id) || !whole(entry.run_number)) return
  const { id, head_sha: sha, head_branch: ref } = entry
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || typeof ref !== 'string') return
  const updated = date(entry.updated_at)
  const started = date(entry.run_started_at)
  if (!updated || !started) return
  return {
    project,
    id,
    number: entry.run_number,
    ...(whole(entry.run_attempt) && { attempt: entry.run_attempt }),
    status: statusOfRun(entry.status, entry.conclusion),
    ref: safeLabel(ref, 255),
    sha,
    updated,
    started,
    title: safeLabel(typeof entry.display_title === 'string' ? entry.display_title : '', 200),
    url: `https://github.com/${project}/actions/runs/${id}`,
  }
}
function job(entry: unknown): Job | undefined {
  if (!isRecord(entry) || !whole(entry.id) || typeof entry.name !== 'string') return
  const steps = Array.isArray(entry.steps) ? entry.steps.filter(isRecord) : []
  return {
    id: entry.id,
    name: safeLabel(entry.name, 200),
    status: statusOfRun(entry.status, entry.conclusion),
    started: date(entry.started_at),
    ended: date(entry.completed_at),
    steps: steps.slice(0, 60).map((step) => ({
      name: safeLabel(typeof step.name === 'string' ? step.name : '', 200),
      status: statusOfRun(step.status, step.conclusion),
    })),
  }
}
function reason(stderr: string, code: number) {
  if (/HTTP 404/.test(stderr)) return 'repositório não encontrado ou sem acesso (HTTP 404)'
  if (/HTTP 40[13]/.test(stderr)) return 'acesso recusado pelo GitHub'
  if (/auth login|not logged/i.test(stderr)) return 'o GitHub CLI não está conectado'
  if (/MAXBUFFER/.test(stderr)) return 'a resposta passou do limite de tamanho'
  return code === -1 ? 'o GitHub CLI (gh) não respondeu ou não está instalado' : 'falha na consulta'
}

const tooMany = 'a execução tem mais jobs ou artefatos do que a AXIOM lê'
const truncated = (data: unknown, items: unknown[]) =>
  isRecord(data) && Number(data.total_count) > items.length

/** Distinct archives can share a name. An id does not establish their chronology. */
function reportIds(items: unknown[]) {
  const ids = new Set<number>()
  for (const item of items.filter(isRecord)) {
    if (String(item.name).includes('junit') && item.expired === false && whole(item.id))
      ids.add(item.id)
  }
  return [...ids]
}

/** Reads GitHub Actions through the GitHub CLI. AXIOM never sees or stores the token. */
export class GitHub {
  constructor(private readonly command: Command = run) {}

  async runs(project: string, limit = 10): Promise<{ pipelines: Pipeline[]; gaps: string[] }> {
    try {
      const data = await this.json(`repos/${project}/actions/runs?per_page=${limit}`)
      const entries = isRecord(data) && Array.isArray(data.workflow_runs) ? data.workflow_runs : []
      const pipelines = entries.flatMap((entry) => pipeline(entry, project) ?? [])
      const gaps = pipelines.length ? [] : [`GitHub, ${project}: nenhum pipeline retornado.`]
      return { pipelines, gaps }
    } catch (error) {
      return { pipelines: [], gaps: [`GitHub, ${project}: ${message(error)}.`] }
    }
  }
  async detail(
    project: string,
    id: number,
    finished: boolean,
    attempt?: number,
  ): Promise<RunDetail> {
    const base = `repos/${project}/actions/runs/${id}`
    try {
      const data = await this.json(base + '/jobs?per_page=100')
      const entries = isRecord(data) && Array.isArray(data.jobs) ? data.jobs : []
      const jobs = entries.flatMap((entry) => job(entry) ?? [])
      if (truncated(data, entries)) return { jobs, tests: undefined, gap: tooMany }
      if (!finished) return { jobs, tests: undefined, gap: '' }
      // Artifacts are listed for the whole run. A retry might have published none.
      if (attempt && attempt > 1)
        return {
          jobs,
          tests: undefined,
          gap:
            'Tentativa do fluxo ' +
            String(attempt) +
            '. A tentativa de origem dos artefatos é desconhecida',
        }
      return { jobs, ...(await this.report(project, base)) }
    } catch (error) {
      return { jobs: [], tests: undefined, gap: message(error) }
    }
  }
  /** Last lines of one job. GitHub only releases the text when the job ends. */
  async log(project: string, id: number) {
    const result = await this.get(`repos/${project}/actions/jobs/${id}/logs`)
    return redact(result.toString('utf8').replaceAll(colours, ''))
      .split('\n')
      .filter((line) => !/##\[(?:end)?group\]/.test(line))
      .slice(-60)
      .map((line) => line.replace(/^\S+Z /, '').slice(0, 300))
      .join('\n')
  }
  private async report(project: string, base: string) {
    try {
      const data = await this.json(base + '/artifacts?per_page=100')
      const items = isRecord(data) && Array.isArray(data.artifacts) ? data.artifacts : []
      if (truncated(data, items)) return { tests: undefined, gap: tooMany }
      const found = reportIds(items)
      if (!found.length)
        return { tests: undefined, gap: 'o pipeline não publicou um artefato com "junit" no nome' }
      // Every report counts: a failure in the second one must never disappear.
      const groups = await Promise.all(
        found.map(async (artifact) => {
          const zip = await this.get(`repos/${project}/actions/artifacts/${artifact}/zip`)
          return readZipped(zip, '.xml').map((xml) => ({ artifact, xml }))
        }),
      )
      const reports = groups.flat()
      if (!reports.length)
        return { tests: undefined, gap: 'o artefato "junit" não tem um relatório XML' }
      const tests = reports.flatMap(({ artifact, xml }) =>
        readReport(xml).map((test) => ({ ...test, artifact })),
      )
      return { tests, gap: '' }
    } catch (error) {
      return { tests: undefined, gap: message(error) }
    }
  }
  private async json(path: string): Promise<unknown> {
    return JSON.parse((await this.get(path)).toString('utf8'))
  }
  /** Reads only: the method is fixed and the path comes from validated names and numbers. */
  private async get(path: string) {
    const result = await this.command('gh', ['api', '--method', 'GET', path])
    if (result.code !== 0) throw new Error(reason(result.stderr, result.code))
    return result.stdout
  }
}
const message = (error: unknown) =>
  error instanceof SyntaxError || !(error instanceof Error)
    ? 'resposta não reconhecida'
    : error.message.replace(/\.$/, '')
