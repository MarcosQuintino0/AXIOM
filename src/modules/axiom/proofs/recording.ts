/* Turns what one execution did, and what the page recorded, into a draft for the vault. */
import type { LabOperation, LabReader, LabReceipt } from '../missions/model.js'
import type { CaptureMedia, CaptureReport, CaptureStep, ExchangeFields } from './capture/model.js'
import type { ProofExchange, ProofSettings, ProofStep } from './model.js'
import { protect } from './protect.js'
import { describe, type Query, readSales } from './sales.js'
import type { ProofDraft } from './vault.js'
import { readClaimed } from './vault-files.js'

type Writes = LabOperation['kind']
const writes: ReadonlySet<string> = new Set<Writes>([
  'create-sale',
  'cancel-sale',
  'edit-note',
  'send-receipt',
])

/** Sales that a step touches: the ones it names and the ones that its receipts created. */
const saleIds = (operations: readonly LabOperation[], receipts: readonly LabReceipt[]) => [
  ...operations.flatMap((operation) => ('sale' in operation ? [operation.sale] : [])),
  ...receipts.map((receipt) => receipt.sale),
]

/** The steps of one execution, written while the engine works and even without a browser. */
export class StepLog {
  private readonly steps: Omit<ProofStep, 'index'>[] = []
  private readonly missing = new Set<string>()
  /** Sales with a receipt of this execution, also the ones from before a restart. */
  private readonly owned = new Set<string>()

  constructor(
    private readonly lab: LabReader,
    /** Effect of an operation in the laboratory, by its key. */
    private readonly effect: (key: string) => LabReceipt | undefined,
    private readonly clock: () => number,
  ) {}

  /** What could not be read or did not happen. */
  gaps(): string[] {
    return [...this.missing]
  }

  /** Whether a sale belongs to this execution. */
  owns(sale: string): boolean {
    return this.owned.has(sale)
  }

  /** Run a batch once and keep the records from before and after it. */
  async perform(
    operations: readonly LabOperation[],
    work: () => Promise<LabReceipt[]>,
  ): Promise<LabReceipt[]> {
    const started = this.time()
    const before = this.read(saleIds(operations, []).filter((sale) => this.owns(sale)))
    try {
      const receipts = await work()
      this.write(operations, { origin: 'performed', started, before, receipts })
      return receipts
    } catch (error) {
      // An error does not tell whether the effect happened, so the laboratory is asked.
      const receipts = this.effects(operations)
      if (receipts.length > 0)
        this.write(operations, { origin: 'performed', started, before, receipts })
      if (receipts.length < operations.length)
        this.missing.add(`Ação sem efeito no laboratório: ${describe(operations)}.`)
      throw error
    }
  }

  /** Record actions that had already happened before a restart. */
  recover(operations: readonly LabOperation[], receipts: readonly LabReceipt[]): void {
    const started = receipts[0]?.time ?? this.time()
    this.write(operations, { origin: 'recovered', started, before: [], receipts })
  }

  count(origin: ProofStep['origin']): number {
    return this.steps.filter((step) => step.origin === origin).length
  }

  /** Every step, followed by the searches of the scenario. */
  all(queries: readonly Query[]): ProofStep[] {
    const reads = queries.map((query) => ({
      label: query.label,
      kind: query.kind,
      requests: 0,
      origin: 'read' as const,
      shown: false,
      started: query.time,
      ended: query.time,
      before: [],
      after: query.sales,
      exchanges: [],
    }))
    return [...this.steps, ...reads].map((step, index) => ({ index: index + 1, ...step }))
  }

  private time(): string {
    return new Date(this.clock()).toISOString()
  }

  private effects(operations: readonly LabOperation[]): LabReceipt[] {
    try {
      return operations.flatMap(({ key }) => this.effect(key) ?? [])
    } catch {
      this.missing.add('O laboratório fechou antes de informar o efeito da última ação.')
      return []
    }
  }

  /** Reading for the evidence must never change the result of the test. */
  private read(ids: readonly string[]): ProofStep['before'] {
    try {
      return readSales(this.lab, ids)
    } catch {
      this.missing.add('Alguns registros da venda não puderam ser lidos.')
      return []
    }
  }

  private write(
    operations: readonly LabOperation[],
    step: Pick<ProofStep, 'origin' | 'started' | 'before'> & { receipts: readonly LabReceipt[] },
  ): void {
    const { origin, started, before, receipts } = step
    for (const { sale } of receipts) this.owned.add(sale)
    this.steps.push({
      label: describe(operations),
      kind: operations[0]?.kind ?? 'view',
      requests: operations.length,
      origin,
      shown: false,
      started,
      ended: this.time(),
      before,
      after: this.read(saleIds(operations, receipts).filter((sale) => this.owns(sale))),
      exchanges: [],
    })
  }
}

/** Data created only for this execution. */
export const preparationOf = (steps: readonly ProofStep[]): string[] =>
  steps
    .filter((step) => step.kind === 'create-sale')
    .flatMap((step) => step.after.map((sale) => `${step.label}: ${sale.id}, só para este teste.`))

const wordsOf = (fields: ExchangeFields) =>
  Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, protect(String(value))]))

const exchangeOf = (exchange: CaptureStep['exchanges'][number]): ProofExchange => ({
  method: exchange.method,
  path: protect(exchange.path),
  status: exchange.status,
  ms: exchange.ms,
  request: wordsOf(exchange.request),
  response: wordsOf(exchange.response),
})

/** Whether a step of the page can be the one that the engine recorded. */
function sameKind(own: ProofStep, page: CaptureStep): boolean {
  if (own.origin === 'performed') return writes.has(page.kind) && page.kind === own.kind
  return page.kind === (own.origin === 'read' ? own.kind : 'review')
}

/** Pair both lists in order. A step that the page did not record stays without a screen. */
function pair(steps: readonly ProofStep[], page: readonly CaptureStep[]): Map<number, CaptureStep> {
  const free = [...page]
  const pairs = new Map<number, CaptureStep>()
  for (const step of steps) {
    const at = free.findIndex((entry) => sameKind(step, entry))
    const [found] = at < 0 ? [] : free.splice(at, 1)
    if (found) pairs.set(step.index, found)
  }
  return pairs
}

/** A sale that the page opened at the end only to show it. Its records are already known. */
function checkOf(page: CaptureStep, steps: readonly ProofStep[]): ProofStep {
  const sales = steps.flatMap((step) => step.after)
  const sale = sales.findLast((entry) => entry.id === page.after?.sale)
  return {
    index: steps.length + 1,
    label: protect(page.label),
    kind: 'view',
    requests: 0,
    origin: 'read',
    shown: false,
    started: page.started,
    ended: page.ended,
    before: [],
    after: sale ? [sale] : [],
    exchanges: [],
  }
}

const moments = {
  before: 'Antes',
  answer: 'Resposta',
  after: 'Depois',
  result: 'Resultado conferido',
}

function mediaLabel(media: CaptureMedia, step: ProofStep | undefined): string {
  if (media.kind === 'video') return 'Vídeo da execução na aplicação'
  if (media.kind === 'trace') return 'Registro técnico dos passos e das requisições'
  const moment = media.moment ? moments[media.moment] : 'Tela'
  return step ? `${moment} · passo ${step.index}: ${step.label}` : moment
}

const wanted = (kind: CaptureMedia['kind'], settings: ProofSettings) =>
  ({ screenshot: settings.images, trace: settings.apiLog, video: settings.video })[kind]

/** Screenshots are small and explain more, so they come first when space is short. */
const rank = { screenshot: 0, trace: 1, video: 2 }

export interface PageRecord {
  report: CaptureReport
  folder: string
}

/** Join what the page recorded. Files are checked here and refused when they do not match. */
export function joinPage(
  engine: readonly ProofStep[],
  { report, folder }: PageRecord,
  settings: ProofSettings,
): { steps: ProofStep[]; media: ProofDraft['media']; gaps: string[] } {
  const pairs = pair(engine, report.steps)
  const paired = new Set(pairs.values())
  const steps = [...engine]
  for (const page of report.steps.filter((step) => step.kind === 'review' && !paired.has(step))) {
    const own = checkOf(page, steps)
    steps.push(own)
    pairs.set(own.index, page)
  }
  const owners = new Map([...pairs].map(([own, page]) => [page.index, own]))
  const chosen = report.media.filter((media) => wanted(media.kind, settings))
  const media = chosen.flatMap((entry) => {
    const body = readClaimed(folder, entry)
    if (!body) return []
    const own = owners.get(entry.step ?? 0) ?? 0
    const { kind, mime, bytes, sha256, width = 0, height = 0 } = entry
    const label = mediaLabel(entry, steps[own - 1])
    return [{ info: { kind, mime, label, bytes, sha256, width, height, step: own }, body }]
  })
  media.sort((left, right) => rank[left.info.kind] - rank[right.info.kind])
  const lost = chosen.length - media.length
  return {
    steps: steps.map((step) => {
      const page = pairs.get(step.index)
      if (!page) return step
      const exchanges = settings.apiLog ? page.exchanges.map(exchangeOf) : []
      const { videoMs } = page
      const inVideo = settings.video && page.shown && videoMs !== undefined
      return { ...step, shown: page.shown, exchanges, ...(inVideo && { videoMs }) }
    }),
    media,
    gaps: [
      ...report.gaps.map(protect),
      ...(lost > 0
        ? [`Arquivos da gravação que não conferiram e não foram guardados: ${lost}.`]
        : []),
    ],
  }
}
