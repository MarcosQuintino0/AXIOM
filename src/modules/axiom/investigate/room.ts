/*
 * The room of one investigation: the code, the request, the bench and the four commands. The
 * investigator works freely, and AXIOM does what it asks and records. Only after the first opinion
 * it shows what may be missing. Nothing here interprets the words of the request.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { answerText, type Keep } from './answer.js'
import { type BenchPlace, ended, Instance, type Ran } from './bench.js'
import { type Change, changesBetween, changesText, usesOf } from './changes.js'
import { contains, copyRepository, folderName, git, renew } from './copies.js'
import { readGit } from './git-reader.js'
import { judges, type Opinion, readOpinion } from './opinion.js'
import { aFewAtOnce, Pair } from './pair.js'
import { PastRuns } from './past-runs.js'
import { reachesOf, reachText } from './reach.js'
import { type Recipe, setupOf } from './recipe.js'
import { Repeats } from './repeats.js'
import { goneFrom, review, type TestResult } from './review.js'
import { missingRules, readRules } from './rules.js'
import type { SavedTest, SavedTests } from './saved.js'
import { secondLook } from './second-look.js'
import { copyTest, textOfTest } from './test-files.js'
import { wasWritten } from './written.js'

export interface Source {
  /** `owner/name` of the registration. */
  name: string
  /** Folder of the original. It is only read. */
  folder: string
}
export interface RoomSettings {
  /** Folder where the investigator works. */
  folder: string
  sources: readonly Source[]
  recipe: Recipe | undefined
  saved: SavedTests
  /** Folders with the documentation kept in the Acervo. */
  knowledge: readonly string[]
  bench: Omit<BenchPlace, 'recipe' | 'folder'>
  /** Called after each command, so that the panel shows what is happening. */
  onProgress: (text: string) => void
}
export interface Delivery {
  repository: string
  before: string | undefined
  after: string
}

const deliveredIn = (list: readonly Delivery[]) =>
  list.map(({ repository, after }) => [repository, after])

const unchecked = 'Falta rodar `conferir` com o parecer.'
const unseen = 'Falta olhar o que a AXIOM mostrou e rodar `conferir` de novo.'
const titleOf = (source: string, file: string) =>
  source.match(/^\s*\/\/\s*(.+)$/m)?.[1]?.trim() ?? file

/** Name of a test of another investigation inside this one. */
const keptId = (note: string) => `guardado-${note}`
/** The record of a test that could not even start. */
const neverRan = (folder: string, error: string): Ran => ({
  steps: [],
  checks: [],
  videos: [],
  error,
  folder,
  born: 0,
  seeded: 0,
  started: 0,
  ended: 0,
})

/** State and commands of one investigation. */
export class Room {
  deliveries: Delivery[] = []
  changes: Change[] = []
  opinion: Opinion | undefined
  readonly results = new Map<string, TestResult>()
  /** Every run, including the ones that a correction replaced. */
  readonly history: { id: string; title: string; at: string; folder: string }[] = []
  /** What the last check of the opinion still asked for. Any new run asks for another check. */
  pending: string[] = [unchecked]
  private readonly past = new PastRuns()
  /** What may be missing is shown once, after the investigator already has an opinion of its own. */
  /** When the last step was shown: before the first test, without the memory, and after it. */
  private readonly looked = new Set<'sem testes' | 'com testes'>()
  private closed = false
  private pair: Pair | undefined
  private readonly repeats: Repeats
  private tests = 0
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly settings: RoomSettings) {
    this.repeats = new Repeats(settings.recipe?.together ?? 1)
  }

  /** Folder of one repository inside `codigo`, `anterior` and `entregue`. */
  shortName(name: string) {
    return folderName(
      name,
      this.settings.sources.map((it) => it.name),
    )
  }
  codeOf(name: string) {
    return join(this.settings.folder, 'codigo', this.shortName(name))
  }

  /** Copy the code with its history. */
  async open() {
    for (const { name, folder } of this.settings.sources)
      await copyRepository(folder, this.codeOf(name))
  }

  /** The commands share the product, so they run one after the other. Git only reads the copies. */
  command(name: string, args: readonly string[]): Promise<string> {
    const failed = (error: unknown) =>
      `NÃO FUNCIONOU: ${error instanceof Error ? error.message : String(error)}`
    if (name === 'git') return this.reading(args).catch(failed)
    const next = this.turn.then(() => this.dispatch(name, args)).catch(failed)
    this.turn = next
    return next
  }

  private async reading([first = '', ...args]: readonly string[]) {
    const names = this.settings.sources.map((it) => it.name)
    const source = names.find((name) => this.shortName(name) === first)
    if (source) return readGit(this.codeOf(source), args)
    const known = names.map((name) => this.shortName(name)).join(', ')
    throw new Error(`Use "git REPOSITORIO comando". Repositórios: ${known}.`)
  }

  private dispatch(name: string, args: readonly string[]): Promise<string> {
    if (this.closed) throw new Error(ended)
    if (name === 'ambiente') return this.environment(args)
    if (name === 'testar') return this.testing(args)
    if (name === 'conferir') return this.checking(args)
    return Promise.resolve('Comandos: git, ambiente, testar e conferir.')
  }

  // ------------------------------------------------------------------ ambiente

  private async delivery(text: string, alone: boolean): Promise<Delivery & { note: string }> {
    const { sources } = this.settings
    const [first = '', rest] = text.split(/:(.+)/)
    const named = rest ? sources.find(({ name }) => this.shortName(name) === first) : sources[0]
    if (!named)
      throw new Error(`Repositórios: ${sources.map((it) => this.shortName(it.name)).join(', ')}.`)
    const [left = '', right] = (rest ?? first).split('..')
    const code = this.codeOf(named.name)
    const idOf = (it: string) =>
      git(code, 'rev-parse', '--verify', '--end-of-options', `${it}^{commit}`)
    const after = await idOf(right ?? left)
    // The first commit has nothing before it, and a shallow copy does not know what it had.
    if (alone) return { repository: named.name, before: undefined, after, note: '' }
    const asked = await idOf(right === undefined ? `${after}^` : left)
    if ((await git(code, 'rev-list', '--count', `${asked}..${after}`)) === '0')
      throw new Error('A versão anterior já contém a entrega. Confira a ordem dos commits.')
    // What others delivered meanwhile would look like something that this delivery removed.
    const before = await git(code, 'merge-base', asked, after)
    const note =
      before === asked
        ? ''
        : `\nA versão ${asked.slice(0, 9)} tem mudanças que não estão na entrega. Por isso a anterior é ${before.slice(0, 9)}, de onde a entrega saiu.`
    return { repository: named.name, before, after, note }
  }

  private async copyVersions(version: 'anterior' | 'entregue') {
    const { folder, sources } = this.settings
    const copies: Record<string, string> = {}
    for (const { name, folder: original } of sources) {
      const own = this.deliveries.find((it) => it.repository === name)
      const commit = version === 'entregue' ? own?.after : own?.before
      const copy = join(folder, version, this.shortName(name))
      const at = commit ?? (await git(this.codeOf(name), 'rev-parse', 'HEAD'))
      // What the last build or run left behind must not reach another version.
      await renew(original, copy, at)
      copies[name] = copy
    }
    return copies
  }

  private async environment(args: readonly string[]) {
    const alone = args.includes('--sem-anterior')
    const wanted = args.filter((arg) => !arg.startsWith('--'))
    const chosen = wanted.length ? wanted : ['HEAD']
    const found = await Promise.all(chosen.map((text) => this.delivery(text, alone)))
    await this.closeBench()
    this.past.restart(isDeepStrictEqual(deliveredIn(this.deliveries), deliveredIn(found)))
    this.looked.clear()
    this.results.clear()
    this.repeats.clear()
    this.pending = [unchecked]
    this.deliveries = found.map(({ repository, before, after }) => ({ repository, before, after }))
    this.changes = []
    const lists: string[] = []
    for (const { repository, before, after, note } of found) {
      if (!before) continue
      const code = this.codeOf(repository)
      const changes = await changesBetween(code, before, after)
      this.changes.push(...changes)
      const list = changesText(changes, await usesOf(code, after, changes))
      const reaches = await reachesOf(code, after, changes)
      lists.push(
        `Mudanças em ${this.shortName(repository)} (${before.slice(0, 9)}..${after.slice(0, 9)}):${note}\n${list}${reaches.length ? `\n\nO valor novo também entra em linhas que não mudaram:\n${reachText(reaches)}` : ''}`,
      )
    }
    return [await this.raise(alone), ...lists].join('\n\n')
  }

  private async raise(alone: boolean) {
    const { recipe, folder, bench } = this.settings
    if (!recipe)
      return 'Este produto ainda não tem receita, então nada roda. Leia o código das versões e use inconclusivo: nada pode ser dado como provado.'
    const place: BenchPlace = { ...bench, recipe, folder: join(folder, '..') }
    this.settings.onProgress('Subindo as versões do produto')
    const delivered = await this.copyVersions('entregue')
    const previous = alone ? undefined : await this.copyVersions('anterior')
    if (this.closed) throw new Error(ended)
    this.pair = new Pair(
      new Instance(place, 'entregue', delivered),
      previous && new Instance(place, 'anterior', previous),
      recipe.setups,
    )
    const both = alone ? '' : ' e anterior/'
    return `${alone ? 'Só a versão entregue está subindo.' : 'As duas versões estão subindo, com os mesmos dados iniciais.'} O código já está em entregue/${both}. Não espere: continue lendo e escreva os primeiros testes. \`testar\` aguarda o que ainda não terminou.`
  }

  /** A file that the investigator wrote inside the room. */
  private inside(name: string | undefined) {
    const path = resolve(this.settings.folder, name ?? '')
    if (!name || !contains(this.settings.folder, path) || !existsSync(path))
      throw new Error(`Arquivo não encontrado na sala: ${name ?? ''}`)
    return path
  }

  private json(name: string | undefined): unknown {
    try {
      return JSON.parse(readFileSync(this.inside(name), 'utf8'))
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new Error(`JSON inválido: ${error.message}`, { cause: error })
      throw error
    }
  }

  // -------------------------------------------------------------------- testar

  private async testing(names: readonly string[]) {
    const { pair } = this
    if (!pair) throw new Error('Suba as versões com `ambiente` antes de testar.')
    if (!names.length) throw new Error('Informe o arquivo do teste.')
    const files = names.map((name) => this.inside(name))
    // The name is also the key of each step in the opinion.
    if (files.some((file) => !/^[\p{L}\p{N}_.-]+\.mjs$/u.test(basename(file))))
      throw new Error(
        'O arquivo do teste precisa terminar em .mjs e ter só letras, números, ponto e traço no nome.',
      )
    const results = await this.fewAtOnce(files, (file) => this.test(pair, file))
    const goneOf = ({ id, after }: TestResult) => goneFrom(after, this.past.failed.get(id) ?? [])
    return answerText(results, this.keepWhole, goneOf) + this.repeats.learned()
  }

  /** A text that is too long for one answer stays in a file of the room. */
  private readonly keepWhole: Keep = (id, whole) => {
    mkdirSync(join(this.settings.folder, 'saidas'), { recursive: true })
    writeFileSync(join(this.settings.folder, 'saidas', `${id}.txt`), whole)
  }

  private fewAtOnce<Item>(items: readonly Item[], work: (item: Item) => Promise<TestResult>) {
    return aFewAtOnce(items, this.settings.recipe?.together ?? 1, work)
  }

  private async test(pair: Pair, file: string, saved = false): Promise<TestResult> {
    if (this.closed) throw new Error(ended)
    const id = basename(file, '.mjs')
    const source = readFileSync(file, 'utf8')
    const setup = setupOf(source)
    const title = titleOf(source, id) + (setup && ` [${setup}]`)
    this.settings.onProgress(`Testando: ${title}`)
    const turn = ++this.tests
    const folder = join(
      this.settings.folder,
      '..',
      'provas',
      `${String(turn).padStart(3, '0')}-${id}`,
    )
    // What runs is the copy, so the evidence and the repetition are always of the same file.
    const copy = copyTest(file, folder)
    const [after, before] = await pair.run(copy, folder)
    const result: TestResult = {
      id,
      title,
      before,
      after,
      differences: await this.repeats.compare(pair, copy, [after, before]),
      ...(saved && { saved }),
    }
    this.past.add(result, textOfTest(copy))
    this.past.swung(id, this.repeats.swung(copy, after))
    this.results.set(id, result)
    this.pending = [unchecked]
    this.history.push({ id, title, at: new Date().toISOString(), folder })
    writeFileSync(join(folder, 'resultado.json'), JSON.stringify(result))
    return result
  }

  // ------------------------------------------------------------------ conferir

  private async checking([name]: readonly string[]) {
    const opinion = readOpinion(this.json(name))
    const missing = await this.unseen(opinion)
    const problems = this.reviewed(opinion)
    if (problems.length) this.pending = problems
    else this.pending = missing ? [unseen] : await this.confirm(opinion)
    this.opinion = opinion
    if (!this.pending.length) return 'Parecer aceito. Termine com uma frase.'
    return [
      ...(missing
        ? [
            `Antes de fechar, veja o que pode ter faltado. Isto aparece uma vez só.\n\n${missing}`,
            'Teste o que fizer sentido, sem repetir o que já provou, e atualize o parecer.',
          ]
        : []),
      ...(problems.length || !missing
        ? [`Ainda falta:\n${this.pending.map((it) => `- ${it}`).join('\n')}`]
        : []),
      'Depois rode `conferir` de novo.',
    ].join('\n\n')
  }

  /** What may have been missed. It is shown once without any test and once after the tests. */
  private async unseen(opinion: Opinion) {
    const tested = this.results.size > 0
    // Before the first test the memory cannot run, and the review already asks for one.
    const early = this.pair && !tested && opinion.verdict !== 'inconclusivo'
    const moment = tested ? 'com testes' : 'sem testes'
    if (early || this.looked.has(moment)) return ''
    const missing = await this.lookAgain(opinion)
    this.looked.add(moment)
    return missing
  }

  private reviewed(opinion: Opinion) {
    const { results, past, settings } = this
    return review({
      results,
      opinion,
      failed: past.failed,
      unstable: past.unstable,
      written: (source, sentence) => wasWritten(settings.folder, source, sentence),
    })
  }

  /** What the memory, the documentation and the change say that the investigator did not. */
  private async lookAgain(opinion: Opinion) {
    const { sources, knowledge } = this.settings
    // Without a delivery to judge, the last commit says nothing about the subject.
    const changes = judges(opinion.kind) ? this.changes : []
    const own = [...this.results.values()]
    const subject = [
      JSON.stringify(opinion),
      ...own.flatMap(({ title, after }) => [
        title,
        ...after.steps.map(({ label }) => label),
        ...after.checks.map(({ name, rule }) => `${name} ${rule}`),
      ]),
    ].join('\n')
    const documentation = readRules(
      sources.map((it) => this.codeOf(it.name)),
      knowledge,
    )
    const saved = await this.remember(changes, subject)
    const near = missingRules(documentation, changes, subject)
    // Who looks for defects and compares two versions wants to know what the newer one did.
    const compared = opinion.kind === 'pergunta' ? [] : this.changes
    return secondLook({ own, changes: compared, saved, keep: this.keepWhole, ...near })
  }

  /** Run again, in both versions, the tests of other investigations that go through the same place. */
  private async remember(changes: readonly Change[], subject: string) {
    const { pair, settings } = this
    // Without any test of its own, the product may not even have come up.
    if (!pair || !this.results.size) return []
    const found = settings.saved.related(changes, subject)
    if (found.length)
      settings.onProgress(`Rodando ${found.length} testes guardados de outras investigações`)
    return this.fewAtOnce(found, (note) => this.testSaved(pair, note))
  }

  /** An old test may ask for something that no longer exists, and that stops nobody else. */
  private async testSaved(pair: Pair, { id: note, title }: SavedTest): Promise<TestResult> {
    const id = keptId(note)
    const folder = join(this.settings.folder, 'guardados', note)
    try {
      const file = copyTest(this.settings.saved.fileOf(note), folder, `${id}.mjs`)
      return await this.test(pair, file, true)
    } catch (error) {
      if (this.closed) throw error
      const why = error instanceof Error ? error.message : String(error)
      const ran = neverRan(folder, why)
      // What only the delivered version could not open says nothing about the previous one.
      const both = this.deliveries.some((it) => it.before) && !why.includes('na entregue')
      const before = both ? ran : undefined
      const result = { id, title, before, after: ran, differences: [], saved: true }
      this.results.set(id, result)
      return result
    }
  }

  /** The repetition may show that a defect is not what it seemed, so the opinion is read again. */
  private async confirm(opinion: Opinion) {
    if (!this.pair) return []
    const open = await this.repeats.confirm(this.pair, opinion, this.results, {
      fileOf: (id) => this.fileOf(id),
      onProgress: this.settings.onProgress,
    })
    return open.length ? open : this.reviewed(opinion)
  }

  /** The copy that ran last. What the investigator edits afterwards is not in it. */
  private fileOf(id: string) {
    return join(this.history.findLast((it) => it.id === id)?.folder ?? '', `${id}.mjs`)
  }

  /** Keep the steps of every test that says something. No result goes with them. */
  keepTests() {
    const discarded = this.opinion?.discarded ?? {}
    return [...this.results.values()]
      .filter(({ id, after }) => !discarded[id] && !after.error && after.checks.length)
      .map(({ id, title, after, saved }) =>
        saved
          ? this.settings.saved.share(id.slice(keptId('').length), this.changes)
          : this.settings.saved.keep(this.fileOf(id), title, after, this.changes),
      )
  }

  private async closeBench() {
    await this.pair?.close()
    this.pair = undefined
  }
  /** End everything, also a build or a test in the middle, and wait for it. */
  async close() {
    this.closed = true
    await this.closeBench()
    await this.turn
    await this.closeBench()
  }
}
