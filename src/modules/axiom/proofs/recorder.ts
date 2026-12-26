import type {
  CaseSpec,
  Evidence,
  LabOperation,
  Laboratory,
  LabReader,
  LabReceipt,
  Outcome,
} from '../missions/model.js'
import type { Attempt } from '../missions/store-attempts.js'
import type { CaptureOptions, CaptureReport, CaptureResult } from './capture/model.js'
import type { ProofRun, ProofSettings } from './model.js'
import { protect } from './protect.js'
import { joinPage, preparationOf, StepLog } from './recording.js'
import { observeReader, outsideGaps, type Query } from './sales.js'
import type { ProofVault } from './vault.js'
import { digestOf } from './vault-files.js'

/** What the recorder uses of a session of the page. */
interface PageSession {
  readonly reader: LabReader
  perform(operations: LabOperation[], work: () => Promise<LabReceipt[]>): Promise<LabReceipt[]>
  revisit(receipts: LabReceipt[]): Promise<void>
  finish(result?: CaptureResult): Promise<CaptureReport>
}
export type BeginCapture = (options: CaptureOptions) => Promise<PageSession>

export interface RecorderOptions {
  vault: ProofVault
  laboratory: Laboratory
  clock: () => number
  /** Opens the page of the product. Undefined keeps only the steps and records. */
  capture: BeginCapture | undefined
  /** Profile of authorized sources, chosen by the operator when the panel starts. */
  impactProfile: string | undefined
}

/** One execution that is about to start. */
export interface Start {
  attempt: Attempt
  spec: Pick<CaseSpec, 'id' | 'title'>
  role: ProofRun['role']
  round: number
  agent: string
  /** The same case already failed in this attempt, so this execution repeats a failure. */
  repeatsFailure: boolean
  signal: AbortSignal
}

interface Page {
  session: PageSession
  folder: string
}
interface Opened {
  page?: Page
  gaps: string[]
}
/** How an execution ended. Without evidence it was interrupted and proves nothing. */
interface Ending {
  status: Outcome
  evidence?: Evidence
  gaps: string[]
}

const comparisonOf = (evidence: Evidence) => ({
  state: 'complete' as const,
  subject: protect(evidence.subject),
  expected: protect(evidence.expected),
  observed: protect(evidence.observed),
  caution: protect([evidence.caution, evidence.inconclusive].filter(Boolean).join(' ')),
  /** The digest covers the original text, as the result of the mission does. */
  evidenceDigest: digestOf(JSON.stringify(evidence)),
})
const changedVersion = 'A versão instalada mudou durante a execução. O resultado não vale.'
const withoutComparison = {
  state: 'interrupted' as const,
  subject: '',
  expected: '',
  observed: '',
  caution: '',
  evidenceDigest: '',
}

/** Remember the first call, so that a page that fails never repeats an effect. */
function once<T>(work: () => Promise<T>): () => Promise<T> {
  let first: Promise<T> | undefined
  return () => (first ??= work())
}

/** The recording of one execution. A failure here never changes the test. */
export class Recording {
  /** Reads of the scenario. The searches become steps. */
  readonly reader: LabReader
  private readonly queries: () => Query[]
  private readonly log: StepLog
  private readonly started: string

  constructor(
    private readonly options: RecorderOptions,
    private readonly start: Start,
    private readonly opened: Opened,
  ) {
    const { laboratory, clock } = options
    const { base } = start.attempt
    const lab = laboratory.reader(base)
    const log = new StepLog(lab, (key) => laboratory.find(base, key), clock)
    const observed = observeReader(opened.page?.session.reader ?? lab, clock, (id) => log.owns(id))
    this.reader = observed.reader
    this.queries = observed.queries
    this.log = log
    this.started = new Date(clock()).toISOString()
  }

  /** Apply a batch exactly once, by the page when there is one. */
  perform(operations: LabOperation[], work: () => Promise<LabReceipt[]>): Promise<LabReceipt[]> {
    const apply = once(work)
    return this.log.perform(operations, async () => {
      const shown = await this.throughPage(operations, apply)
      // The answer is always the one of the laboratory, with its own error when it has one.
      const receipts = await apply()
      if (!shown) this.opened.gaps.push('A tela falhou em uma ação, que foi feita sem gravação.')
      return receipts
    })
  }

  private async throughPage(
    operations: LabOperation[],
    apply: () => Promise<LabReceipt[]>,
  ): Promise<boolean> {
    try {
      await this.opened.page?.session.perform(operations, apply)
      return true
    } catch {
      return false
    }
  }

  /** Show records of actions that already happened. Nothing is sent. */
  async recover(operations: LabOperation[], receipts: LabReceipt[]): Promise<void> {
    this.log.recover(operations, receipts)
    try {
      await this.opened.page?.session.revisit(receipts)
    } catch {
      this.opened.gaps.push('A tela não mostrou a ação que já tinha acontecido antes da retomada.')
    }
  }

  /** Keep the execution that reached a comparison. Returns whether it could be kept. */
  async complete(evidence: Evidence, status: Outcome): Promise<boolean> {
    if (!this.sameLaboratory()) return this.interrupt(changedVersion)
    const { expected, observed } = evidence
    const result = { expected: protect(expected), observed: protect(observed), status }
    const recovered = this.log.count('recovered')
    const gaps =
      recovered > 0
        ? [
            `A execução foi retomada depois de uma interrupção. Passos já feitos, só lidos e não reenviados: ${recovered}.`,
          ]
        : []
    return this.keep({ status, evidence, gaps }, result)
  }

  /** Keep what was really done before an interruption, without any conclusion. */
  async interrupt(reason: string): Promise<boolean> {
    if (this.log.count('performed') > 0)
      return this.keep({ status: 'unknown', gaps: [reason] }, undefined)
    await this.close()
    return true
  }

  /** The version is checked again at the end, because a base may be installed at any moment. */
  private sameLaboratory(): boolean {
    const { base, version, generation } = this.start.attempt
    try {
      const installed = this.options.laboratory.installation(base)
      return installed.version === version && installed.generation === generation
    } catch {
      return false
    }
  }

  private async keep(ending: Ending, result: CaptureResult | undefined): Promise<boolean> {
    const { page } = this.opened
    try {
      const report = await page?.session.finish(result).catch(() => undefined)
      // Closing the page takes seconds, so the version is checked again before the proof is kept.
      const valid = !ending.evidence || this.sameLaboratory()
      const end: Ending = valid
        ? ending
        : { status: 'unknown', gaps: [...ending.gaps, changedVersion] }
      this.save(end, page && report && { report, folder: page.folder })
      return true
    } catch {
      return false
    } finally {
      await this.close()
    }
  }

  private save(ending: Ending, page: Parameters<typeof joinPage>[1] | undefined): void {
    const { vault } = this.options
    const settings = vault.settings()
    const queries = this.queries()
    const steps = this.log.all(queries)
    const joined = page ? joinPage(steps, page, settings) : { steps, media: [], gaps: [] }
    const lost =
      this.opened.page && !page ? ['A gravação da tela falhou e não pôde ser guardada.'] : []
    const discarded = ending.status === 'passed' && !settings.keepPassed
    const unkept = discarded
      ? ['Pela sua configuração, telas e vídeo de casos aprovados não são guardados.']
      : []
    vault.save({
      proof: {
        ...this.identity(ending),
        preparation: preparationOf(joined.steps),
        steps: joined.steps,
        gaps: [
          ...new Set([
            ...this.opened.gaps,
            ...ending.gaps,
            ...this.log.gaps(),
            ...outsideGaps(queries),
            ...lost,
            ...joined.gaps,
            ...unkept,
          ]),
        ],
      },
      media: discarded ? joined.media.filter((media) => media.info.kind === 'trace') : joined.media,
    })
  }

  private identity({ evidence, status }: Ending) {
    const { attempt, spec, role, round, agent } = this.start
    const { ticketNumber, version, base, generation } = attempt
    return {
      ...{ attempt: attempt.id, caseId: spec.id, role, round, agent },
      ...{ ticketNumber, version, base, generation },
      title: protect(spec.title),
      status,
      ...(evidence ? comparisonOf(evidence) : withoutComparison),
      started: this.started,
      ended: new Date(this.options.clock()).toISOString(),
    }
  }

  /** Close the page, when it is still open, and delete its folder. */
  private async close(): Promise<void> {
    const { page } = this.opened
    if (!page) return
    await page.session.finish().catch(() => undefined)
    this.options.vault.unstage(page.folder)
  }
}

/** Records the executions of the engine. It never starts one by itself. */
export class ProofRecorder {
  readonly vault: ProofVault
  readonly impactProfile: string | undefined

  constructor(private readonly options: RecorderOptions) {
    this.vault = options.vault
    this.impactProfile = options.impactProfile
  }

  async begin(start: Start): Promise<Recording> {
    const opened = await this.open(start).catch(() => ({
      gaps: ['A tela da aplicação não abriu. O teste rodou sem gravação.'],
    }))
    return new Recording(this.options, start, opened)
  }

  private async open(start: Start): Promise<Opened> {
    const { capture, vault } = this.options
    const settings = vault.settings()
    const gap = capture ? this.unwanted(start, settings) : 'A gravação da tela não está ligada.'
    if (!capture || gap !== '') return { gaps: [gap] }
    const { attempt, spec, role, round, signal } = start
    const folder = vault.stage()
    try {
      const session = await capture({
        folder,
        reader: this.options.laboratory.reader(attempt.base),
        version: attempt.version,
        base: attempt.base,
        caseId: spec.id,
        ...{ role, round, signal },
        purpose: start.repeatsFailure ? 'reproduction' : 'check',
        video: settings.video,
      })
      return { page: { session, folder }, gaps: skipped(settings) }
    } catch (error) {
      vault.unstage(folder)
      throw error
    }
  }

  /** Why the page is not needed for this execution. Empty when it is. */
  private unwanted(start: Start, settings: ProofSettings): string {
    const { attempt, spec, role, round, repeatsFailure } = start
    if (!settings.images && !settings.video && !settings.apiLog)
      return 'Pela sua configuração, telas, vídeo e requisições não são gravados.'
    if (repeatsFailure && !settings.recordReproduction)
      return 'Pela sua configuração, a repetição da falha não é gravada na tela.'
    // It was recorded before a restart, and saving the same evidence keeps the first recording.
    const kept = this.vault.has({ attempt: attempt.id, caseId: spec.id, role, round })
    return kept ? 'A tela já tinha sido gravada antes da retomada.' : ''
  }
}

/** What the person chose not to keep. */
function skipped({ images, video, apiLog }: ProofSettings): string[] {
  const off = [!images && 'telas', !video && 'vídeo', !apiLog && 'requisições'].filter(Boolean)
  return off.length ? [`Pela sua configuração, não foram guardados: ${off.join(', ')}.`] : []
}
