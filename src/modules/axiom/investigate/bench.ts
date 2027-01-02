/*
 * The bench holds the two versions of the product. AXIOM owns it: it builds, starts, restores the
 * initial data and runs each test, so that no result exists without a real run.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { remove } from './copies.js'
import type { Job, Transcript } from './kit.js'
import { freePort, type Running, start } from './processes.js'
import { fill, type Preparation, type Recipe, type Service, type Setup } from './recipe.js'
import { textOfTest } from './test-files.js'

export type Version = 'anterior' | 'entregue'

export interface BenchPlace {
  recipe: Recipe
  /** Disposable folder of this investigation, outside of the product. */
  folder: string
  /** Few variables of the computer, without any credential. */
  env: Record<string, string>
  /** Variables that take the running product off the internet. */
  offline: Record<string, string>
  /** Address of the browser, opened only when a test asks for a screen. */
  browser: () => Promise<string>
}

interface Life {
  services: Record<string, string>
  running: Running[]
  data: string
}
/** What one run left, and the folder with its pictures and videos. */
export type Ran = Transcript & { folder: string }
/** What `antes` did in the previous version, and a copy of the data that it left. */
export type Old = Ran & { data: string }

/** The product did not come up. With data of the previous version, that is what the test found. */
export class Unopened extends Error {}

/** A test without any new step for this long is stuck. It is not a limit of the investigation. */
const stuckMs = 5 * 60_000
/** What anybody who was waiting receives after the end. */
export const ended = 'A investigação foi encerrada.'
const readyMs = 5 * 60_000

const runner = () => {
  const typed = import.meta.url.endsWith('.ts')
  return fileURLToPath(new URL(typed ? './kit.ts' : './kit.js', import.meta.url))
}

/**
 * The browser client asks Linux whether it runs inside Windows, and stops when it may not ask. Both
 * files only tell that.
 */
const systemFacts =
  process.platform === 'linux' ? ['/proc/sys/fs/binfmt_misc/WSLInterop', '/run/WSL'] : []

/** Folder that Node must read so that the runner finds the browser client. */
const program = () => fileURLToPath(new URL('../../../../', import.meta.url))

/** What a test may read, as Node asks for it. */
const readable = (folders: string[]) =>
  [program(), ...folders, ...systemFacts].map((path) => `--allow-fs-read=${path}`)

async function answers(address: string) {
  try {
    const signal = AbortSignal.timeout(3000)
    const { status } = await fetch(address, { signal, redirect: 'manual' })
    return status < 400
  } catch {
    return false
  }
}

type Names = Record<string, string>
const filledIn = (env: Names, values: Names): Names =>
  Object.fromEntries(Object.entries(env).map(([name, value]) => [name, fill(value, values)]))

/** Build servers that stay open after their command would hold the folder of the copy. */
const alone = {
  GRADLE_OPTS: '-Dorg.gradle.daemon=false',
  MSBUILDDISABLENODEREUSE: '1',
  DOTNET_CLI_USE_MSBUILD_SERVER: '0',
  NX_DAEMON: 'false',
}

/** One version of the product, with its own copy, data and ports. */
export class Instance {
  private life: Promise<Life> | undefined
  private turn = 0
  private runs = 0
  private born = Date.now()
  private seeded = Date.now()
  private closed = false
  private readonly working = new Set<Running>()
  private readonly folder: string
  private readonly initial: string

  constructor(
    private readonly place: BenchPlace,
    readonly version: Version,
    /** Copy of each repository at the commit of this version. */
    private readonly copies: Readonly<Record<string, string>>,
    /** Another way of running the same copies. */
    private readonly setup?: Setup,
  ) {
    // A start that failed may have left files behind, so each one has its own folder.
    const bench = join(place.folder, 'bancada')
    mkdirSync(bench, { recursive: true })
    this.folder = mkdtempSync(join(bench, `${version}-`))
    this.initial = join(this.folder, 'inicial')
  }

  /** The same build with other variables. It has its own data. */
  inSetup(setup: Setup) {
    return new Instance(this.place, this.version, this.copies, setup)
  }

  /** Every program goes through here, so that closing ends all of them, also in the middle. */
  private launch(what: Parameters<typeof start>[0]): Running {
    if (this.closed) throw new Error(ended)
    const running = start(what)
    this.working.add(running)
    void running.ended.then(() => this.working.delete(running))
    return running
  }

  private copyOf({ repository }: Service) {
    const copy = this.copies[repository]
    if (!copy) throw new Error(`O repositório ${repository} da receita não está no cadastro.`)
    return copy
  }

  private values(extra: Record<string, string>) {
    return { receita: this.place.recipe.folder, versao: this.version, ...extra }
  }

  private async once({ command, env }: Preparation, cwd: string, values: Record<string, string>) {
    const filled = filledIn(env, values)
    const log = join(this.folder, 'preparar.log')
    const running = this.launch({
      command: command.map((part) => fill(part, values)),
      cwd,
      env: { ...this.place.env, ...alone, ...filled },
      log,
    })
    const code = await running.ended
    if (code !== 0)
      throw new Error(`${command.join(' ')} não funcionou na ${this.version}:\n${running.tail()}`)
  }

  /** Build the copies. */
  async build() {
    for (const service of this.place.recipe.services) {
      const copia = this.copyOf(service)
      for (const step of service.prepare) await this.once(step, copia, this.values({ copia }))
    }
  }

  /**
   * Open the product for the first time and create the initial data. Both versions do it together,
   * so that the dates are also the same, and the product may already write some when it opens.
   */
  async fill() {
    this.born = Date.now()
    const life = await this.open(this.newData(false))
    const created = await this.seed(life).finally(() => close(life))
    this.seeded = Date.now()
    if (created) this.checkSeed(life.data)
    cpSync(life.data, this.initial, { recursive: true })
    this.warm()
  }

  /** Create the initial data through the product. Returns whether the recipe asked for any. */
  private async seed(life: Life) {
    const { steps } = await this.child(life, { test: '', folder: join(this.folder, 'semente') })
    await this.saveData(life)
    return steps.length > 0
  }
  private async saveData({ data }: Life) {
    const { save, folder } = this.place.recipe
    for (const step of save) await this.once(step, folder, this.values({ dados: data }))
  }

  private keepsData(data: string) {
    return this.place.recipe.save.length > 0 || readdirSync(data).length > 0
  }

  /** Data kept elsewhere would mix one test with the next one, and nobody would notice. */
  private checkSeed(data: string) {
    if (this.keepsData(data)) return
    throw new Error(
      'Receita: `semear` criou dados, mas nada ficou na pasta {dados}. Faça o produto gravar nela, ou use "guardar" e "repor".',
    )
  }

  private newData(filled: boolean, from = this.initial) {
    if (this.closed) throw new Error(ended)
    const data = join(this.folder, `dados-${++this.turn}`)
    if (filled) cpSync(from, data, { recursive: true })
    else mkdirSync(data, { recursive: true })
    return data
  }

  private async open(data: string): Promise<Life> {
    const { recipe } = this.place
    for (const step of recipe.restore)
      await this.once(step, recipe.folder, this.values({ dados: data }))
    const ports = new Map<string, number>()
    for (const { name } of recipe.services) ports.set(name, await freePort())
    const services = Object.fromEntries(
      [...ports].map(([name, port]) => [name, `http://127.0.0.1:${port}`]),
    )
    const life: Life = { services, running: [], data }
    try {
      for (const service of recipe.services) await this.startOne(service, data, life)
    } catch (error) {
      await close(life)
      throw error
    }
    return life
  }

  private async startOne(service: Service, data: string, life: Life) {
    const address = life.services[service.name]!
    const copia = this.copyOf(service)
    const urls: Names = Object.fromEntries(
      Object.entries(life.services).map(([name, url]) => [`url:${name}`, url]),
    )
    const values = this.values({
      copia,
      dados: data,
      porta: new URL(address).port,
      ...urls,
    })
    const own = filledIn({ ...service.env, ...this.setup?.env }, values)
    const running = this.launch({
      command: service.start.map((part) => fill(part, values)),
      cwd: copia,
      env: { ...this.place.env, ...alone, ...this.place.offline, ...own },
      log: join(this.folder, `${service.name}.log`),
    })
    life.running.push(running)
    let over = false
    void running.ended.then(() => (over = true))
    const limit = Date.now() + readyMs
    while (!(await answers(address + service.ready))) {
      if (over || Date.now() > limit)
        throw new Unopened(
          `O serviço ${service.name} não subiu na ${this.version}:\n${running.tail()}`,
        )
      await wait(40)
    }
  }

  /** Have the next clean start ready while the investigator thinks. */
  private warm() {
    if (this.closed || this.life) return
    this.life = this.open(this.newData(true))
    // Whoever asks for it receives the failure. Nobody may ask.
    this.life.catch(() => undefined)
  }

  /** Another program may take the port before the service does, so a new start has a second chance. */
  private ready(): Promise<Life> {
    if (!this.life) this.warm()
    return this.life?.catch(() => this.open(this.newData(true))) ?? this.open(this.newData(true))
  }

  /** Open the data that the previous version left for one test. */
  private async reopen(data: string) {
    // With one test at a time the data may live outside of the folder, where only one start fits.
    if (this.place.recipe.together === 1) {
      const waiting = this.life
      this.life = undefined
      const other = await waiting?.catch(() => undefined)
      if (other) await close(other)
    }
    return this.open(this.newData(true, data))
  }

  private async child(
    life: Life,
    { test, folder, ...part }: Pick<Job, 'test' | 'folder' | 'prepares' | 'old'>,
  ) {
    mkdirSync(folder, { recursive: true })
    const { recipe } = this.place
    const source = test ? textOfTest(test) : ''
    const browser = /\btela\b/.test(source) ? await this.place.browser() : ''
    const support = join(recipe.folder, 'apoio.mjs')
    const job: Job = {
      test,
      support,
      services: life.services,
      folder,
      browser,
      born: this.born,
      seeded: this.seeded,
      ...part,
    }
    const file = join(folder, 'tarefa.json')
    writeFileSync(file, JSON.stringify(job))
    const running = this.launch({
      command: [
        process.execPath,
        '--permission',
        // Newer versions of Node also close the network, and the runner has its own rule for it.
        ...(process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []),
        ...readable([folder, recipe.folder, ...(test ? [dirname(test)] : [])]),
        `--allow-fs-write=${folder}`,
        '--disable-warning=ExperimentalWarning',
        '--disable-warning=SecurityWarning',
        runner(),
        file,
      ],
      cwd: folder,
      env: this.place.env,
      log: join(folder, 'saida.log'),
    })
    const { code, last } = await untilStuck(running)
    const record = join(folder, 'registro.json')
    // type rationale: the kit of this same version writes the record.
    if (existsSync(record)) return JSON.parse(readFileSync(record, 'utf8')) as Transcript
    const why = code === null ? 'parou sem nenhum passo novo por cinco minutos' : 'não terminou'
    const stopped = `O teste ${why}. ${running.tail().slice(-800)}`
    if (!test) throw new Error(`Os dados iniciais não foram criados na ${this.version}. ${stopped}`)
    const moments = { born: this.born, seeded: this.seeded, started: last, ended: last }
    return { steps: [], checks: [], error: stopped, videos: [], ...moments }
  }

  /** Run `antes` of one test from the initial data and keep a copy of what it left. */
  async prepare(test: string, folder: string): Promise<Old> {
    const data = join(this.folder, `antigos-${++this.runs}`)
    const ran = await this.using(this.take(), test, folder, async (life, own) => {
      const record = await this.child(life, { test, folder: own, prepares: true })
      await this.saveData(life)
      // The product may only write everything when it ends.
      await close(life)
      if (this.keepsData(life.data)) cpSync(life.data, data, { recursive: true })
      else
        record.error ||=
          'O sistema não deixa os dados na pasta {dados} da receita, então `antes` não tem como levá-los para a outra versão.'
      return record
    })
    return { ...ran, data }
  }

  /** Run one test from the initial data, or from the one that `antes` left. */
  run(test: string, folder: string, old?: Old): Promise<Ran> {
    const taken = old ? this.reopen(old.data) : this.take()
    return this.using(taken, test, folder, (life, own) =>
      this.child(life, { test, folder: own, old }),
    )
  }

  /** The clean start that is ready. Taken before waiting, because another test may begin. */
  private take() {
    const taken = this.ready()
    this.life = undefined
    return taken
  }

  /** Work with one start, and leave another clean one on the way. */
  private async using(
    taken: Promise<Life>,
    test: string,
    folder: string,
    work: (life: Life, own: string) => Promise<Transcript>,
  ): Promise<Ran> {
    const life = await taken
    // The next clean start also takes memory, so only a recipe that allows it has two at a time.
    if (this.place.recipe.together > 1) this.warm()
    try {
      const own = join(
        folder,
        `${basename(test).replace(/\W+/g, '-')}-${this.version}-${++this.runs}`,
      )
      return { ...(await work(life, own)), folder: own }
    } finally {
      await close(life)
      // What does not leave now leaves with the whole bench.
      await remove(life.data).catch(() => undefined)
      this.warm()
    }
  }

  /** End everything at once, also a build or a test in the middle. */
  async close() {
    this.closed = true
    await Promise.all([...this.working].map((running) => running.stop()))
    const life = await this.life?.catch(() => undefined)
    if (life) await close(life)
  }
}

/** Wait for a test, and stop the one that does nothing new for too long. */
async function untilStuck(running: Running) {
  let last = Date.now()
  running.onOutput(() => (last = Date.now()))
  const watch = setInterval(() => {
    if (Date.now() - last > stuckMs) void running.stop()
  }, 1000)
  const code = await running.ended.finally(() => clearInterval(watch))
  return { code, last }
}

const close = async (life: Life) => {
  await Promise.all(life.running.map((running) => running.stop()))
}
