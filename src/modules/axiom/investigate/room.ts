/*
 * The room of one investigation: the code, the request, the bench and the four commands. The
 * investigator asks, and AXIOM does and records. Nothing here interprets the words of the request.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { answerText } from './answer.js'
import { type BenchPlace, Instance, type Ran } from './bench.js'
import { type Change, changesBetween, changesText, usesOf } from './changes.js'
import { differences, noiseOf } from './compare.js'
import { contains, copyRepository, git, readText } from './copies.js'
import { type Opinion, type Plan, readOpinion, readPlan } from './plan.js'
import type { Recipe } from './recipe.js'
import { failures, review, type TestResult } from './review.js'
import { flat, missingRules, readRules } from './rules.js'
import type { SavedTests } from './saved.js'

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

const unchecked = 'Falta rodar `conferir` com o parecer.'
const shortName = (name: string) => name.split('/').at(-1)!
const titleOf = (source: string, file: string) =>
  source.match(/^\s*\/\/\s*(.+)$/m)?.[1]?.trim() ?? file

const passedIn = (ran: Ran | undefined, check: string) =>
  ran?.checks.findLast(({ name }) => name === check)?.passed

/** State and commands of one investigation. */
export class Room {
  deliveries: Delivery[] = []
  changes: Change[] = []
  plan: Plan | undefined
  opinion: Opinion | undefined
  readonly results = new Map<string, TestResult>()
  /** Every run, including the ones that a correction replaced. */
  readonly history: { id: string; title: string; at: string; folder: string }[] = []
  /** What the last check of the opinion still asked for. Any new run asks for another check. */
  pending: string[] = [unchecked]
  private readonly dropped = new Map<string, Set<string>>()
  private after: Instance | undefined
  private before: Instance | undefined
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly settings: RoomSettings) {}

  codeOf(name: string) {
    return join(this.settings.folder, 'codigo', shortName(name))
  }

  /** Copy the code with its history. */
  async open() {
    for (const { name, folder } of this.settings.sources)
      await copyRepository(folder, this.codeOf(name))
  }

  /** The commands share the product, so they run one after the other. */
  command(name: string, args: readonly string[]): Promise<string> {
    const next = this.turn
      .then(() => this.dispatch(name, args))
      .catch(
        (error: unknown) =>
          `NÃO FUNCIONOU: ${error instanceof Error ? error.message : String(error)}`,
      )
    this.turn = next
    return next
  }

  private dispatch(name: string, args: readonly string[]): Promise<string> {
    if (name === 'ambiente') return this.environment(args)
    if (name === 'plano') return this.planning(args)
    if (name === 'testar') return this.testing(args)
    if (name === 'conferir') return this.checking(args)
    return Promise.resolve('Comandos: ambiente, plano, testar e conferir.')
  }

  // ------------------------------------------------------------------ ambiente

  private async delivery(text: string): Promise<Delivery> {
    const { sources } = this.settings
    const [first = '', rest] = text.split(/:(.+)/)
    const named = rest ? sources.find(({ name }) => shortName(name) === first) : sources[0]
    if (!named)
      throw new Error(`Repositórios: ${sources.map((it) => shortName(it.name)).join(', ')}.`)
    const [left = '', right] = (rest ?? first).split('..')
    const code = this.codeOf(named.name)
    const idOf = (it: string) =>
      git(code, 'rev-parse', '--verify', '--end-of-options', `${it}^{commit}`)
    const after = await idOf(right ?? left)
    const before = await idOf(right === undefined ? `${after}^` : left)
    if ((await git(code, 'rev-list', '--count', `${before}..${after}`)) === '0')
      throw new Error('A versão anterior já contém a entrega. Confira a ordem dos commits.')
    return { repository: named.name, before, after }
  }

  private async copyVersions(version: 'anterior' | 'entregue') {
    const { folder, sources } = this.settings
    const copies: Record<string, string> = {}
    for (const { name, folder: original } of sources) {
      const own = this.deliveries.find((it) => it.repository === name)
      const commit = version === 'entregue' ? own?.after : own?.before
      const copy = join(folder, version, shortName(name))
      const at = commit ?? (await git(this.codeOf(name), 'rev-parse', 'HEAD'))
      await copyRepository(original, copy, at)
      copies[name] = copy
    }
    return copies
  }

  private async environment(args: readonly string[]) {
    const alone = args.includes('--sem-anterior')
    const wanted = args.filter((arg) => !arg.startsWith('--'))
    await this.closeBench()
    this.results.clear()
    this.dropped.clear()
    this.pending = [unchecked]
    const chosen = wanted.length ? wanted : ['HEAD']
    const found = await Promise.all(chosen.map((text) => this.delivery(text)))
    this.deliveries = alone ? found.map((it) => ({ ...it, before: undefined })) : found
    this.changes = []
    const lists: string[] = []
    for (const { repository, before, after } of this.deliveries) {
      if (!before) continue
      const code = this.codeOf(repository)
      const changes = await changesBetween(code, before, after)
      this.changes.push(...changes)
      const list = changesText(changes, await usesOf(code, after, changes))
      lists.push(
        `Mudanças em ${shortName(repository)} (${before.slice(0, 9)}..${after.slice(0, 9)}):\n${list}`,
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
    const started = Date.now()
    this.after = new Instance(place, 'entregue', await this.copyVersions('entregue'))
    if (!alone) this.before = new Instance(place, 'anterior', await this.copyVersions('anterior'))
    try {
      await Promise.all([this.after.build(), this.before?.build()])
    } catch (error) {
      await this.closeBench()
      throw error
    }
    const seconds = Math.round((Date.now() - started) / 1000)
    return `Ambiente pronto em ${seconds} s. ${alone ? 'Só a versão entregue está de pé.' : 'As duas versões estão de pé, com os mesmos dados iniciais.'} O código de cada uma está em entregue/${alone ? '' : ' e anterior/'}.`
  }

  // --------------------------------------------------------------------- plano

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

  private async planning([name]: readonly string[]) {
    const plan = readPlan(this.json(name))
    const said = JSON.stringify(plan)
    const code = this.settings.sources.map((it) => this.codeOf(it.name))
    const documentation = readRules(code, this.settings.knowledge)
    const { rules, others } = missingRules(documentation, this.changes, said)
    const saved = this.settings.saved.related(this.changes, said)
    const added = rules.map((rule, index) => ({
      id: `R${index + 1}`,
      text: `${rule.file}:${rule.line} ${rule.title} · ${rule.text.replaceAll(/\s+/g, ' ').slice(0, 500)}`,
    }))
    const kept = saved.map((test, index) => ({ id: `G${index + 1}`, text: test.title, test }))
    mkdirSync(join(this.settings.folder, 'guardados'), { recursive: true })
    for (const { test } of kept)
      copyFileSync(
        this.settings.saved.fileOf(test.id),
        join(this.settings.folder, 'guardados', `guardado-${test.id}.mjs`),
      )
    const extra = kept.map(({ id, text }) => ({ id, text }))
    this.plan = { ...plan, items: [...plan.items, ...added, ...extra] }
    return Promise.resolve(
      [
        `Plano aceito: ${plan.items.map(({ id }) => id).join(', ')}.`,
        added.length
          ? `\nRegras ligadas ao código que mudou e que o seu plano não cita. Teste a que fizer sentido. Às outras responda nao-se-aplica, com o motivo:\n${added.map((it) => `${it.id} ${it.text}`).join('\n')}${others ? `\nHá mais ${others} trechos parecidos na documentação.` : ''}`
          : '\nNenhuma regra nova na documentação.',
        kept.length
          ? `\nTestes guardados de outras investigações que passam por aqui. Rode todos:\n${kept.map(({ id, text, test }) => `${id} guardados/guardado-${test.id}.mjs · ${text} · olhar: ${test.watch.join('; ')}`).join('\n')}`
          : '',
      ].join('\n'),
    )
  }

  // -------------------------------------------------------------------- testar

  private async testing(names: readonly string[]) {
    if (!this.after) throw new Error('Suba as versões com `ambiente` antes de testar.')
    if (!names.length) throw new Error('Informe o arquivo do teste.')
    const results: TestResult[] = []
    for (const name of names) results.push(await this.test(this.inside(name)))
    return answerText(results, (id, text) => {
      mkdirSync(join(this.settings.folder, 'saidas'), { recursive: true })
      writeFileSync(join(this.settings.folder, 'saidas', `${id}.txt`), text)
    })
  }

  private async test(file: string): Promise<TestResult> {
    if (!file.endsWith('.mjs')) throw new Error('O arquivo do teste precisa terminar em .mjs.')
    const id = basename(file, '.mjs')
    const source = readFileSync(file, 'utf8')
    const title = titleOf(source, id)
    this.settings.onProgress(`Testando: ${title}`)
    const turn = this.history.length + 1
    const folder = join(
      this.settings.folder,
      '..',
      'provas',
      `${String(turn).padStart(3, '0')}-${id}`,
    )
    mkdirSync(folder, { recursive: true })
    copyFileSync(file, join(folder, basename(file)))
    const [after, before] = await Promise.all([
      this.after!.run(file, folder),
      this.before?.run(file, folder),
    ])
    const result: TestResult = {
      id,
      title,
      before,
      after,
      differences: before ? await this.compare(file, folder, before, after) : [],
    }
    const earlier = this.results.get(id)
    if (earlier)
      this.dropped.set(id, new Set([...(this.dropped.get(id) ?? []), ...failures(earlier)]))
    this.results.set(id, result)
    this.pending = [unchecked]
    this.history.push({ id, title, at: new Date().toISOString(), folder })
    writeFileSync(join(folder, 'resultado.json'), JSON.stringify(result))
    return result
  }

  /** Both versions run again, because a value that changes by itself is not a difference. */
  private async compare(file: string, folder: string, before: Ran, after: Ran) {
    if (!differences(before, after).length) return []
    const [oldAgain, newAgain] = await Promise.all([
      this.before!.run(file, folder),
      this.after!.run(file, folder),
    ])
    return differences(before, after, {
      before: noiseOf(before, oldAgain),
      after: noiseOf(after, newAgain),
    })
  }

  // ------------------------------------------------------------------ conferir

  private async checking([name]: readonly string[]) {
    const opinion = readOpinion(this.json(name))
    const problems = review({
      plan: this.plan,
      results: this.results,
      opinion,
      changes: this.changes,
      dropped: this.dropped,
      written: (source, sentence) => this.written(source, sentence),
    })
    this.pending = problems.length ? problems : await this.repeat(opinion)
    this.opinion = opinion
    if (!this.pending.length) return 'Parecer aceito. Termine com uma frase.'
    return `Ainda falta:\n${this.pending.map((it) => `- ${it}`).join('\n')}\nResolva e rode \`conferir\` de novo.`
  }

  /** The sentence of a rule, in the previous version of the code or in the Acervo. */
  private written(source: string, sentence: string) {
    const said = flat(sentence)
    const name = source.replace(/^\/?(?:codigo|anterior|entregue)\//, '').replace(/:\d+$/, '')
    const copies = this.settings.sources.map((it) => shortName(it.name))
    const places = [name, `anterior/${name}`, ...copies.map((copy) => `anterior/${copy}/${name}`)]
    return (
      said.split(' ').length >= 4 &&
      places
        .map((place) => resolve(this.settings.folder, place))
        .filter((path) => this.ruleFile(path))
        .some((path) => flat(readText(path)).includes(said))
    )
  }
  private ruleFile(path: string) {
    const { folder } = this.settings
    const known = [join(folder, 'anterior'), join(folder, 'acervo')]
    return known.some((it) => contains(it, path)) && existsSync(path) && statSync(path).isFile()
  }

  /** A defect only counts when both versions behave the same way again from the initial data. */
  private async repeat({ defects }: Opinion) {
    const unstable: string[] = []
    const main = defects.map(({ title, proofs: [{ test, check }] }) => ({ title, test, check }))
    for (const test of new Set(main.map((it) => it.test))) {
      const last = this.history.findLast(({ id }) => id === test)!
      const file = join(last.folder, `${test}.mjs`)
      this.settings.onProgress(`Repetindo a prova: ${last.title}`)
      const folder = join(last.folder, 'repeticao')
      const [after, before] = await Promise.all([
        this.after!.run(file, folder),
        this.before?.run(file, folder),
      ])
      const first = this.results.get(test)!
      for (const { title, check } of main.filter((it) => it.test === test)) {
        const again = [after, before].map((ran) => passedIn(ran, check))
        const then = [first.after, first.before].map((ran) => passedIn(ran, check))
        if (again.join() !== then.join())
          unstable.push(
            `"${title}": na repetição, "${check}" deu outro resultado. Ele não é estável: ache a condição que o causa`,
          )
      }
    }
    return unstable
  }

  /** Keep the steps of the tests that the opinion uses. No result goes with them. */
  keepTests() {
    const used = new Set(
      [
        ...Object.values(this.opinion?.answers ?? {}).flatMap(({ proofs }) => proofs),
        ...(this.opinion?.defects ?? []).flatMap(({ proofs }) => proofs),
      ].map(({ test }) => test),
    )
    return [...used].flatMap((id) => {
      const result = this.results.get(id)
      const last = this.history.findLast((it) => it.id === id)
      if (!result || !last || result.after.error || !result.after.checks.length) return []
      const source = readFileSync(join(last.folder, `${id}.mjs`), 'utf8')
      return [this.settings.saved.keep(source, result.title, result.after, this.changes)]
    })
  }

  private async closeBench() {
    await Promise.all([this.after?.close(), this.before?.close()])
    this.after = this.before = undefined
  }
  async close() {
    await this.turn
    await this.closeBench()
  }
}
