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
import { distrustVersions, type OtherVersions } from './match-versions.js'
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
import {
  declaredVersion,
  type FileCache,
  kindsFor,
  readFiles,
  readPackages,
  SourceFailure,
} from './sources.js'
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
  reading: 'Espere a leitura das fontes terminar e tente de novo.',
  sources: 'Selecione o código do frontend ou o contrato da API para iniciar o mapa.',
  empty:
    'Nenhuma tela ou operação foi localizada nas pastas locais vinculadas. Confira os repositórios do produto.',
  version: 'Escreva a versão do produto que este mapa representa.',
}

/** What decides the sources of one reading. */
type Selection = Pick<CoverageMap, 'picked' | 'files'>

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
  /** An action is reading the sources to change the map. No other one can start meanwhile. */
  private reserved = false
  /** Grows when another map or another reading takes the screen. Older comparisons are dropped. */
  private generation = 0
  private products: readonly Product[] = []
  /** Reading behind the map on screen. Before the first map it only has the declared version. */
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
  get announced(): Check['changes'] {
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

  /**
   * Read only the sources selected for one map. Private records that fail to open keep their last
   * reading. The caller decides whether the result still belongs to the map on screen.
   */
  async read({ picked, files }: Selection = this.need()): Promise<Material> {
    const { product } = this.space
    if (!product) throw new Refusal(texts.missing)
    const known = Object.keys(files)
    const kinds = kindsFor(picked)
    const reading = await readFiles(product, { cache: this.cache, kinds, known })
    const library = picked.includes('documents')
      ? readProductKnowledge(this.space, this.products)
      : undefined
    const failed = library?.state === 'failed'
    if (failed) reading.gaps.push('A Biblioteca não pôde ser lida agora.')
    const held = failed ? known.filter((key) => key.startsWith('biblioteca:')) : []
    return {
      ...reading,
      unread: [...reading.unread, ...held],
      knowledge: library?.state === 'ready' ? library.model.rules : [],
      tickets: picked.includes('tickets') ? this.space.arrivals().map(ticketOf) : [],
    }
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
  private async compare(): Promise<void> {
    const { generation } = this
    const reading = await this.read().catch((error: unknown) => {
      if (error instanceof SourceFailure) return error
      throw error
    })
    // This reading was for a map that already left the screen, so the current one is compared.
    if (generation !== this.generation) return this.update.running ? undefined : this.compare()
    if (reading instanceof SourceFailure) {
      this.problem = reading.message
      this.check = nothing
    } else {
      this.problem = ''
      this.material = reading
      this.check = compareSources(this.need(), reading)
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

  /** Version suggested to the person. It opens nothing besides the `package.json` files. */
  async suggestedVersion() {
    const { product } = this.space
    const files = product ? await readPackages(product) : []
    if (!this.loaded) this.material = { files, gaps: [], unread: [], knowledge: [], tickets: [] }
    return declaredVersion(files)
  }

  /** Join a reading to a copy of the map. The caller decides when the copy becomes the map. */
  join(map: CoverageMap, material: Material, now: string): MergeResult {
    const draft = deriveDraft(material, map.picked)
    const unread = new Set(material.unread)
    const previous = new Map(map.tests.map(({ file, digest }) => [file, digest]))
    const held = map.tests.filter((test) => unread.has(test.file))
    map.tests = [...held, ...findTests(material.files)].slice(0, 5000)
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
    const before = new Set(map.cases.map((item) => item.id))
    const result = mergeDraft(map, draft, holds, now)
    distrustVersions(map, before, () => this.otherVersions(map.version), previous)
    return result
  }
  /** Saved maps of the other versions, only to compare what their tests checked. */
  private otherVersions(version: string): OtherVersions {
    const others = this.store.versions().filter((name) => name !== version)
    const maps = others.flatMap((name) => {
      try {
        return this.store.read(name) ?? []
      } catch (error) {
        if (error instanceof DamagedMap) return []
        throw error
      }
    })
    return { maps, damaged: maps.length < others.length }
  }

  /** Start the map of one version, or change the sources of a version that already has one. */
  start(input: { version: string; picked: SourceGroup[] }) {
    return this.alone(() => this.startAlone(input))
  }
  private async startAlone(input: { version: string; picked: SourceGroup[] }) {
    const { picked } = input
    const version = input.version.trim().slice(0, 60)
    if (!version || /\p{Cc}/u.test(version)) throw new Refusal(texts.version)
    if (!picked.includes('frontend') && !picked.includes('contract'))
      throw new Refusal(texts.sources)
    const now = new Date().toISOString()
    const files = this.savedVersion(version)?.files ?? {}
    const material = await this.readOrRefuse({ picked, files })
    // The person can still choose cases during the reading, so the map is taken after it.
    const known = this.savedVersion(version)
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
    this.settled(material)
    return map
  }
  private savedVersion(version: string) {
    try {
      return this.store.read(version)
    } catch (error) {
      throw new Refusal(error instanceof Error ? error.message : texts.missing)
    }
  }
  private async readOrRefuse(selection: Selection) {
    try {
      return await this.read(selection)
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
    this.generation++
    // The other version can have other sources, and the next visit reads them.
    this.material = undefined
    this.check = nothing
    this.recheck()
    this.reindex()
  }
  private settled(material: Material) {
    this.generation++
    this.material = material
    this.check = nothing
    this.problem = ''
    this.damaged = false
    this.recheck()
    this.reindex()
  }

  /** Bring the map to the current sources with calculation only. */
  refresh() {
    return this.alone(() => this.refreshAlone())
  }
  private async refreshAlone() {
    const material = await this.readOrRefuse(this.need())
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
    this.settled(material)
    return result
  }
  /** Called by the job with a finished copy of the map and the reading that made it. */
  finish(map: CoverageMap, material: Material) {
    this.replace(map)
    this.settled(material)
  }
  record(map: CoverageMap, entry: Entry) {
    map.history.unshift(entry)
    map.history = map.history.slice(0, 100)
  }
  requireIdle() {
    if (this.update.running) throw new Refusal(texts.running)
    if (this.reserved) throw new Refusal(texts.reading)
  }
  /** Take the only place of an action that changes the map, before its first wait. */
  private async alone<T>(work: () => Promise<T>): Promise<T> {
    this.requireIdle()
    this.reserved = true
    try {
      return await work()
    } finally {
      this.reserved = false
    }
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
