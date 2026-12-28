/** Coverage map of one registered product: reading, comparison, choices of the person and jobs. */
import type { ProductReport } from '../../../contracts/product-map.js'
import type { AdvisorClient } from '../advisor.js'
import type { Agent } from '../claude-agent.js'
import type { OpenBrowser } from '../failure-lab/runner.js'
import { ticketOf } from '../inbox.js'
import { readProductKnowledge } from '../knowledge-link.js'
import { Refusal } from '../missions/model.js'
import type { Product } from '../products.js'
import type { Workspace } from '../workspace.js'
import { unanalysed } from './analysis.js'
import { type Check, compareSources } from './check.js'
import { deriveDraft, type Material } from './derive.js'
import { type Reading as DocumentText, readingOf, stillStates } from './match-text.js'
import { mergeDraft, type MergeResult } from './merge.js'
import {
  type Case,
  type CoverageMap,
  emptyMap,
  type Entry,
  type SourceGroup,
  type WatchGroup,
} from './model.js'
import { reportOf } from './numbers.js'
import { PhotoJob } from './photo-job.js'
import { declaredVersion, type FileCache, readFiles, SourceFailure } from './sources.js'
import { CoverageStore, DamagedMap } from './store.js'
import { findTests, indexTests, resultSources, type TestIndex } from './tests.js'
import { UpdateJob } from './update-job.js'

export interface CoverageOptions {
  /** Real clients by default. Tests inject agents with a fixed answer. */
  agents?: Partial<Record<AdvisorClient, Agent>>
  browser?: OpenBrowser
  /** How long a comparison of the sources stays valid, in milliseconds. */
  freshMs?: number
}

const texts = {
  missing: 'Mapeie o produto antes de usar esta ação.',
  running: 'Espere a atualização do mapa terminar, ou cancele antes.',
  sources: 'Selecione o código do frontend ou o contrato da API para iniciar o mapa.',
  empty:
    'Nenhuma tela ou operação foi localizada nas pastas locais vinculadas. Confira os repositórios do produto.',
  version: 'Escreva a versão do produto que este mapa representa.',
}

const nothing: Check = { changes: [], version: '' }

/** What the sources gave, said in one sentence. */
function impactOf({ added, removed, decisions }: MergeResult) {
  const parts = [
    added && `${added} ${added === 1 ? 'item novo' : 'itens novos'}`,
    removed && `${removed} ${removed === 1 ? 'item retirado' : 'itens retirados'}`,
    decisions.length &&
      `${decisions.length} ${decisions.length === 1 ? 'decisão pendente' : 'decisões pendentes'}`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') + '.' : 'Os casos continuam os mesmos.'
}

export class Coverage {
  private readonly store: CoverageStore
  private readonly cache: FileCache = new Map()
  private loaded: CoverageMap | undefined
  private index: TestIndex = new Map()
  private checkedAt = 0
  private visiting: Promise<void> | undefined
  private products: readonly Product[] = []
  /** Last complete reading of the sources of this product. */
  material: Material | undefined
  check: Check = nothing
  /** Why the sources or the saved map could not be read. The last map stays on screen. */
  problem = ''
  damaged = false
  readonly update: UpdateJob
  readonly photos: PhotoJob

  constructor(
    private readonly space: Workspace,
    folder: string,
    product: string,
    readonly options: CoverageOptions = {},
  ) {
    this.store = new CoverageStore(folder, product)
    this.update = new UpdateJob(this)
    this.photos = new PhotoJob(this, folder, product)
    this.load()
  }

  private load() {
    const version = this.store.current()
    if (version === undefined) return
    try {
      this.loaded = this.store.read(version)
    } catch (error) {
      if (!(error instanceof DamagedMap)) throw error
      this.damaged = true
      this.problem = error.message
      return
    }
    const { update } = this.loaded ?? {}
    if (!this.loaded || update?.status !== 'running') return
    this.loaded.update = {
      ...update,
      status: 'interrupted',
      problem: 'O AXIOM foi fechado durante a atualização. O mapa anterior foi preservado.',
    }
    this.save()
  }

  get map() {
    return this.loaded
  }
  /** The map, for an action that cannot start without one. */
  need(): CoverageMap {
    if (!this.loaded) throw new Refusal(texts.missing)
    return this.loaded
  }
  get tests(): TestIndex {
    return this.index
  }
  get report(): ProductReport {
    return reportOf(this.productName, this.need(), this.index)
  }
  get productName() {
    return this.space.profile.product
  }
  get base() {
    return this.space.product?.base ?? ''
  }
  get allowed() {
    return this.space.options.allowAssistant
  }
  get versions() {
    return this.store.versions()
  }
  get watch() {
    return this.store.watch()
  }
  /** Changes of the kinds that the person asked to know about. */
  get announced() {
    return this.check.changes.filter((change) => this.watch.includes(change.group))
  }
  get pending() {
    return this.loaded?.decisions.filter((entry) => entry.status === 'pending') ?? []
  }
  /** Sources that an agent has not read in their current version. */
  get unread() {
    return this.loaded && this.material ? unanalysed(this.loaded, this.material.files) : []
  }
  get live() {
    return this.update.running || this.photos.running
  }
  /** Whether some registered repository has a local folder to read. */
  get readable() {
    return !!this.space.product?.repositories.some((item) => item.folder)
  }

  save() {
    if (this.loaded) this.store.save(this.loaded)
  }
  /** Replace the whole map at once, so that a failure in the middle never leaves half of it. */
  replace(map: CoverageMap) {
    this.store.save(map)
    this.loaded = map
    this.reindex()
  }
  setWatch(watch: readonly WatchGroup[]) {
    this.need()
    this.store.saveWatch(watch)
  }

  /** Read the sources. Private records that fail to open keep their last reading. */
  async read(): Promise<Material> {
    const { product } = this.space
    if (!product) throw new Refusal(texts.missing)
    const reading = await readFiles(product, this.cache)
    const known = readProductKnowledge(this.space, this.products)
    const held = Object.keys(this.loaded?.files ?? {}).filter((key) =>
      key.startsWith('biblioteca:'),
    )
    const failed = known.state === 'failed'
    if (failed) reading.gaps.push('A Biblioteca não pôde ser lida agora.')
    this.material = {
      ...reading,
      unread: failed ? [...reading.unread, ...held] : reading.unread,
      knowledge: known.state === 'ready' ? known.model.rules : [],
      tickets: this.space.arrivals().map(ticketOf),
    }
    return this.material
  }

  /** Compare the sources again when someone opens the map or the main page. */
  visit(products: readonly Product[] = []) {
    this.products = products
    if (!this.loaded || this.update.running) return Promise.resolve()
    if (Date.now() - this.checkedAt < (this.options.freshMs ?? 4000)) {
      this.reindex()
      return Promise.resolve()
    }
    this.visiting ??= this.compare().finally(() => {
      this.visiting = undefined
    })
    return this.visiting
  }
  private async compare() {
    try {
      const material = await this.read()
      this.problem = ''
      if (this.loaded) this.check = compareSources(this.loaded, material)
    } catch (error) {
      if (!(error instanceof SourceFailure)) throw error
      this.problem = error.message
      this.check = nothing
    }
    this.checkedAt = Date.now()
    this.reindex()
  }
  private reindex() {
    if (!this.loaded) return
    const files = this.material?.files ?? []
    this.index = indexTests(this.loaded, resultSources(this.space, files))
  }
  /** Forget the last comparison, so that the next page looks at the sources again. */
  recheck() {
    this.checkedAt = 0
  }

  /** Version suggested to the person before the first map. */
  async suggestedVersion() {
    const material = await this.read().catch(() => undefined)
    return material ? declaredVersion(material.files) : ''
  }

  /** Join a reading to a copy of the map. The caller decides when the copy becomes the map. */
  join(map: CoverageMap, material: Material, now: string): MergeResult {
    const draft = deriveDraft(material, map.picked)
    map.tests = findTests(material.files).slice(0, 5000)
    const contents = new Map(material.files.map((file) => [file.key, file]))
    const readings = new Map<string, DocumentText>()
    // A part of a longer sentence is not the rule that was confirmed.
    const holds = (key: string, text: string) => {
      const file = contents.get(key)
      if (file?.kind !== 'document') return false
      const reading = readings.get(key) ?? readingOf(file)
      readings.set(key, reading)
      return stillStates(reading, text)
    }
    return mergeDraft(map, draft, holds, now)
  }

  /** Start the map of one version, or change the sources of a version that already has one. */
  async start(input: { version: string; picked: SourceGroup[] }) {
    this.requireIdle()
    const { picked } = input
    const version = input.version.trim().slice(0, 60)
    if (!version || /\p{Cc}/u.test(version)) throw new Refusal(texts.version)
    if (!picked.includes('frontend') && !picked.includes('contract'))
      throw new Refusal(texts.sources)
    const now = new Date().toISOString()
    const known = this.savedVersion(version)
    const material = await this.readOrRefuse()
    const map = known ? { ...structuredClone(known), picked } : emptyMap(version, picked, now)
    const result = this.join(map, material, now)
    if (!map.areas.some((area) => area.path)) throw new Refusal(texts.empty)
    map.history.unshift({
      ...{ at: now, by: 'Leitura das fontes, sem IA', decisions: result.decisions },
      title: known ? 'Fontes do mapa alteradas' : 'Mapa inicial',
      summary: `Leitura das fontes selecionadas para a versão ${version}.`,
      impact: impactOf(result),
    })
    this.replace(map)
    this.store.choose(version)
    this.settled()
    return map
  }
  private savedVersion(version: string) {
    try {
      return this.store.read(version)
    } catch (error) {
      throw new Refusal(error instanceof Error ? error.message : texts.missing)
    }
  }
  private async readOrRefuse() {
    try {
      return await this.read()
    } catch (error) {
      if (error instanceof SourceFailure) throw new Refusal(error.message)
      throw error
    }
  }
  /** Open another version that already has a map. Each one keeps its own choices. */
  open(version: string) {
    this.requireIdle()
    const map = this.savedVersion(version)
    if (!map) throw new Refusal(texts.missing)
    this.store.choose(version)
    this.loaded = map
    this.damaged = false
    this.check = nothing
    this.recheck()
    this.reindex()
  }
  private settled() {
    this.check = nothing
    this.problem = ''
    this.damaged = false
    this.recheck()
    this.reindex()
  }

  /** Bring the map to the current sources with calculation only. */
  async refresh() {
    this.requireIdle()
    this.need()
    const material = await this.readOrRefuse()
    const map = structuredClone(this.need())
    const { changes } = compareSources(map, material)
    const now = new Date().toISOString()
    const result = this.join(map, material, now)
    delete map.update
    this.record(map, {
      ...{ at: now, by: 'Leitura das fontes, sem IA', decisions: result.decisions },
      title: 'Mapa atualizado sem IA',
      summary: changes.length
        ? `Fontes lidas: ${changes
            .map((change) => change.title)
            .slice(0, 8)
            .join(', ')}.`
        : 'As fontes continuam iguais à última leitura.',
      impact: impactOf(result),
    })
    this.replace(map)
    this.settled()
    return result
  }
  /** Called by the job with a finished copy of the map. */
  finish(map: CoverageMap) {
    this.replace(map)
    this.settled()
  }
  record(map: CoverageMap, entry: Entry) {
    map.history.unshift(entry)
    map.history = map.history.slice(0, 100)
  }
  requireIdle() {
    if (this.update.running) throw new Refusal(texts.running)
  }

  caseOf(id: string): Case | undefined {
    return this.loaded?.cases.find((item) => item.id === id)
  }
  async close() {
    await this.update.stop()
    await this.photos.stop()
    this.store.close()
  }
}
