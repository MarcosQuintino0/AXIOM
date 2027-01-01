/*
 * The room of one investigation: the code, the request, the bench and the four commands. The
 * investigator asks, and AXIOM does and records. Nothing here interprets the words of the request.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { answerText } from './answer.js'
import { type BenchPlace, Instance, type Ran } from './bench.js'
import { type Change, changesBetween, changesText, usesOf } from './changes.js'
import { differences, noiseOf } from './compare.js'
import { contains, copyRepository, folderName, git, renew } from './copies.js'
import { readGit } from './git-reader.js'
import { PastRuns } from './past-runs.js'
import { judges, type Opinion, type Plan, readOpinion, readPlan, together } from './plan.js'
import { type Reach, reachesOf, reachText } from './reach.js'
import type { Recipe } from './recipe.js'
import { failedIn, review, type TestResult } from './review.js'
import { flat, missingRules, readRules } from './rules.js'
import type { SavedTests } from './saved.js'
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
const titleOf = (source: string, file: string) =>
  source.match(/^\s*\/\/\s*(.+)$/m)?.[1]?.trim() ?? file

/** What happened each time that the test looked at one thing. */
const passedIn = (ran: Ran | undefined, check: string) =>
  ran?.checks.filter(({ name }) => name === check).map(({ passed }) => passed)

/** State and commands of one investigation. */
export class Room {
  deliveries: Delivery[] = []
  changes: Change[] = []
  private reaches: Reach[] = []
  plan: Plan | undefined
  opinion: Opinion | undefined
  readonly results = new Map<string, TestResult>()
  /** Every run, including the ones that a correction replaced. */
  readonly history: { id: string; title: string; at: string; folder: string }[] = []
  /** What the last check of the opinion still asked for. Any new run asks for another check. */
  pending: string[] = [unchecked]
  private readonly past = new PastRuns()
  private withdrawn: string[] = []
  private closed = false
  private after: Instance | undefined
  private before: Instance | undefined
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly settings: RoomSettings) {}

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
    if (this.closed) throw new Error('A investigação foi encerrada.')
    if (name === 'ambiente') return this.environment(args)
    if (name === 'plano') return this.planning(args)
    if (name === 'testar') return this.testing(args)
    if (name === 'conferir') return this.checking(args)
    return Promise.resolve('Comandos: git, ambiente, plano, testar e conferir.')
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
    this.results.clear()
    this.pending = [unchecked]
    this.deliveries = found.map(({ repository, before, after }) => ({ repository, before, after }))
    this.changes = []
    this.reaches = []
    const lists: string[] = []
    for (const { repository, before, after, note } of found) {
      if (!before) continue
      const code = this.codeOf(repository)
      const changes = await changesBetween(code, before, after)
      this.changes.push(...changes)
      const list = changesText(changes, await usesOf(code, after, changes))
      const reaches = await reachesOf(code, after, changes)
      this.reaches.push(...reaches)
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
    const started = Date.now()
    const delivered = await this.copyVersions('entregue')
    const previous = alone ? undefined : await this.copyVersions('anterior')
    if (this.closed) throw new Error('A investigação foi encerrada.')
    this.after = new Instance(place, 'entregue', delivered)
    if (previous) this.before = new Instance(place, 'anterior', previous)
    const both = [this.after, this.before].filter((it) => it !== undefined)
    const builds = both.map((it) => it.build())
    try {
      await Promise.all(builds)
      await Promise.all(both.map((it) => it.fill()))
    } catch (error) {
      // The other version may still be building, and closing makes it stop.
      await this.closeBench()
      await Promise.allSettled(builds)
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
    this.pending = [unchecked]
    const old = [...(this.plan?.items ?? []).filter(({ id }) => id.startsWith('E'))]
    const texts = new Set(plan.items.map(({ text }) => flat(text)))
    this.withdrawn = [...this.withdrawn, ...old.map(({ text }) => text)].filter(
      (text) => !texts.has(flat(text)),
    )
    const code = this.settings.sources.map((it) => this.codeOf(it.name))
    const documentation = readRules(code, this.settings.knowledge)
    const { rules, others } = missingRules(documentation, this.changes, said)
    const saved = this.settings.saved.related(this.changes, said)
    const added = rules.map((rule, index) => ({
      id: `R${index + 1}`,
      text: `${rule.file}:${rule.line} ${rule.title} · ${rule.text.replaceAll(/\s+/g, ' ').slice(0, 500)}`,
    }))
    const kept = saved.map((test, index) => ({ id: `G${index + 1}`, text: test.title, test }))
    for (const { test } of kept)
      copyTest(
        this.settings.saved.fileOf(test.id),
        join(this.settings.folder, 'guardados', test.id),
        `guardado-${test.id}.mjs`,
      )
    const extra = kept.map(({ id, text }) => ({ id, text }))
    const always = judges(plan.kind) ? together(this.reaches) : []
    this.plan = { ...plan, items: [...plan.items, ...always, ...added, ...extra] }
    return Promise.resolve(
      [
        `Plano aceito: ${plan.items.map(({ id }) => id).join(', ')}.`,
        always.length
          ? `\nPerguntas de todo chamado. Responda cada uma com um teste, que pode ser um dos seus. Se não existe neste caso, use nao-se-aplica, com o motivo:\n${always.map(({ id, text }) => `${id} ${text}`).join('\n')}`
          : '',
        added.length
          ? `\nRegras ligadas ao código que mudou e que o seu plano não cita. Teste a que fizer sentido. Às outras responda nao-se-aplica, com o motivo:\n${added.map((it) => `${it.id} ${it.text}`).join('\n')}${others ? `\nHá mais ${others} trechos parecidos na documentação.` : ''}`
          : '\nNenhuma regra nova na documentação.',
        kept.length
          ? `\nTestes guardados de outras investigações que passam por aqui. Rode todos:\n${kept.map(({ id, text, test }) => `${id} guardados/${test.id}/guardado-${test.id}.mjs · ${text} · olhar: ${test.watch.join('; ')}`).join('\n')}`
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
    // What runs is the copy, so the evidence and the repetition are always of the same file.
    const copy = copyTest(file, folder)
    const [after, before] = await this.both(copy, folder)
    const result: TestResult = {
      id,
      title,
      before,
      after,
      differences: before ? await this.compare(copy, folder, before, after) : [],
    }
    this.past.add(result, textOfTest(copy))
    this.results.set(id, result)
    this.pending = [unchecked]
    this.history.push({ id, title, at: new Date().toISOString(), folder })
    writeFileSync(join(folder, 'resultado.json'), JSON.stringify(result))
    return result
  }

  private both(file: string, folder: string) {
    return Promise.all([this.after!.run(file, folder), this.before?.run(file, folder)])
  }

  /** Both versions run again, because a value that changes by itself is not a difference. */
  private async compare(file: string, folder: string, before: Ran, after: Ran) {
    if (!differences(before, after).length) return []
    const [newAgain, oldAgain] = await this.both(file, folder)
    return differences(before, after, {
      before: noiseOf(before, oldAgain!),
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
      failed: this.past.failed,
      unstable: this.past.unstable,
      withdrawn: this.withdrawn,
      written: (source, sentence) => wasWritten(this.settings.folder, source, sentence),
    })
    this.pending = problems.length ? problems : await this.repeat(opinion)
    this.opinion = opinion
    if (!this.pending.length) return 'Parecer aceito. Termine com uma frase.'
    return `Ainda falta:\n${this.pending.map((it) => `- ${it}`).join('\n')}\nResolva e rode \`conferir\` de novo.`
  }

  /** A defect only counts when both versions behave the same way again from the initial data. */
  private async repeat({ defects }: Opinion) {
    const unstable: string[] = []
    const shown = defects.flatMap((it) =>
      failedIn(it, this.results).map(({ result, check }) => ({ title: it.title, result, check })),
    )
    for (const result of new Set(shown.map((it) => it.result))) {
      const { id, title } = result
      const { folder } = this.history.findLast((it) => it.id === id)!
      this.settings.onProgress(`Repetindo a prova: ${title}`)
      const [after, before] = await this.both(join(folder, `${id}.mjs`), join(folder, 'repeticao'))
      const names = (it: (typeof shown)[number]) => JSON.stringify([it.title, it.check.name])
      const mine = new Map(shown.filter((it) => it.result === result).map((it) => [names(it), it]))
      for (const { title: defect, check } of mine.values()) {
        const again = [after, before].map((ran) => passedIn(ran, check.name))
        const then = [result.after, result.before].map((ran) => passedIn(ran, check.name))
        if (!isDeepStrictEqual(again, then))
          unstable.push(
            `"${defect}": na repetição, "${check.name}" deu outro resultado. Ele não é estável: ache a condição que o causa`,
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
      const file = join(last.folder, `${id}.mjs`)
      return [this.settings.saved.keep(file, result.title, result.after, this.changes)]
    })
  }

  private async closeBench() {
    await Promise.all([this.after?.close(), this.before?.close()])
    this.after = this.before = undefined
  }
  /** End everything, also a build or a test in the middle, and wait for it. */
  async close() {
    this.closed = true
    await this.closeBench()
    await this.turn
    await this.closeBench()
  }
}
