/*
 * Runs one test file against one running version, in a process of its own. Node executes this same
 * file, so it imports nothing of AXIOM and uses only types that Node can erase. The names that a
 * test receives are in Portuguese, because the person who asked for the investigation reads them.
 */
import dgram from 'node:dgram'
import dns from 'node:dns'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { Socket } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util'

import type { Browser, BrowserContext, Locator, Page } from 'playwright'

/** What AXIOM asks from this process. */
export interface Job {
  /** Test file, or empty when only the initial data is created. */
  test: string
  /** Module of the recipe with `semear`, `entrar` and `entrarNaTela`. */
  support: string
  /** Address of each service. The first one is the main address. */
  services: Record<string, string>
  /** Only folder where this process may write. */
  folder: string
  /** Address of the browser that AXIOM opened. */
  browser: string
  /** When the initial data of this version began and ended being created, in milliseconds. */
  born: number
  seeded: number
  /** Run `antes`, which only leaves data for both versions to open. */
  prepares?: boolean
  /** What `antes` did and returned in the previous version. */
  old?: Pick<Transcript, 'steps' | 'handed'> | undefined
}
/** One thing that the test did and everything that the product answered. */
export interface Step {
  n: number
  kind: 'pedido' | 'tela' | 'valor'
  label: string
  who: string
  sent?: unknown
  status?: number
  /** Only the headers that change what a person gets, such as a redirect. */
  headers?: Record<string, string>
  body: unknown
  picture?: string
  /** Film of the same page. */
  video?: string
  /** It happened in the previous version, and only the data came to this one. */
  old?: true
}
export interface Check {
  name: string
  got: unknown
  wanted: unknown
  passed: boolean
  rule: string
  /** Number of the last step before this check. */
  after: number
}
export interface Transcript {
  steps: Step[]
  checks: Check[]
  /** Why the test stopped before its end, or empty. */
  error: string
  videos: string[]
  /** What `antes` returned, for the test that opens its data. */
  handed?: unknown
  /** When the initial data and this test began and ended, to know what each date means. */
  born: number
  seeded: number
  started: number
  ended: number
}

interface Request {
  como?: string
  corpo?: unknown
  cabecalhos?: Record<string, string>
  /** Name of another service of the recipe. */
  em?: string
}
type HeaderList = Record<string, string>
interface Support {
  semear?: (kit: unknown) => Promise<void>
  entrar?: (kit: unknown, person: string) => Promise<HeaderList>
  entrarNaTela?: (kit: unknown, person: string) => Promise<void>
}

interface TestFile {
  default?: (kit: unknown) => Promise<void>
  /** Leaves data in the previous version, before both versions run the test. */
  antes?: (kit: unknown) => Promise<unknown>
}

const loopback = /^(?:localhost|127\.\d+\.\d+\.\d+|::1|\[::1\]|::ffff:127\.\d+\.\d+\.\d+)$/i

const outside = (host: string) => new Error(`Endereço fora do laboratório: ${host}`)

type Call = (...args: unknown[]) => unknown

/** Names and datagrams leave the computer without a connection, so a test has neither. */
function closeNames() {
  dgram.createSocket = () => {
    throw outside('UDP')
  }
  // type rationale: both modules are only read by the names of their functions, checked below.
  for (const target of [dns, dns.promises] as unknown as Record<string, Call>[]) {
    for (const name of Object.keys(target))
      if (/^(?:resolve|reverse|lookupService)/i.test(name) && typeof target[name] === 'function')
        // A class is also replaced, so this one can be called with `new`.
        target[name] = function () {
          throw outside('DNS')
        }
    const { lookup } = target
    target.lookup = (host, ...rest) => {
      if (!loopback.test(String(host))) throw outside(String(host))
      return lookup?.(host, ...rest)
    }
  }
  syncBuiltinESMExports()
}

/** A test only talks to the product and to the browser. The rest is refused before the connection. */
function closeNetwork(addresses: readonly string[]) {
  closeNames()
  const ports = new Set(addresses.filter(Boolean).map((address) => new URL(address).port))
  const original = Socket.prototype.connect
  const guarded = function (this: Socket, ...args: unknown[]) {
    // Node passes the normalized list or the options themselves.
    // type rationale: an array of unknown items, which the previous check does not tell.
    const first: unknown = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0]
    // type rationale: the options of Node, in which each field may be missing.
    const options = (typeof first === 'object' && first !== null ? first : {}) as {
      host?: string
      port?: string | number
      path?: string
    }
    const host = options.host ?? (typeof args[1] === 'string' ? args[1] : 'localhost')
    const port = String(options.port ?? args[0])
    // A path is a pipe to another program of this computer, such as the one of Docker.
    if (options.path || !loopback.test(host) || !ports.has(port)) {
      this.destroy(outside(options.path ?? (loopback.test(host) ? `${host}:${port}` : host)))
      return this
    }
    Reflect.apply(original, this, args)
    return this
  }
  Socket.prototype.connect = guarded
}

const meaningful = /^(?:location|content-type|content-disposition|link|x-(?:pagination|total).*)$/i

const plain = (value: unknown): unknown =>
  // type rationale: a JSON value is validated by whoever reads the record.
  value === undefined ? null : (JSON.parse(JSON.stringify(value) ?? 'null') as unknown)

/** The red circle that shows a person where to look. */
async function circled(page: Page, target: Locator | undefined, path: string) {
  const box = await target?.first().boundingBox()
  if (box)
    await page.evaluate(({ x, y, width, height }) => {
      const mark = document.createElement('div')
      mark.id = 'axiom-circulo'
      const gap = 10
      mark.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;border:4px solid crimson;border-radius:18px;left:${x - gap}px;top:${y - gap}px;width:${width + gap * 2}px;height:${height + gap * 2}px;box-sizing:border-box`
      document.body.append(mark)
    }, box)
  await page.screenshot({ path })
  if (box) await page.evaluate(() => document.querySelector('#axiom-circulo')?.remove())
}

/** One session of one test. */
class Session {
  readonly record: Transcript
  private readonly job: Job
  private readonly support: Support
  private browser: Browser | undefined
  private readonly contexts: BrowserContext[] = []
  private readonly main: string
  /** Each person signs in once, because many products refuse a sequence of sign-ins. */
  private readonly people = new Map<string, Promise<HeaderList>>()
  private asked = 0

  constructor(job: Job, support: Support) {
    this.job = job
    const { born, seeded, old } = job
    const started = Date.now()
    const moments = { born, seeded, started, ended: started }
    this.record = {
      steps: (old?.steps ?? []).map((it) => ({ ...it, old: true })),
      checks: [],
      error: '',
      videos: [],
      ...moments,
    }
    this.support = support
    this.main = Object.values(job.services)[0] ?? ''
  }

  /** The port changes at each start, so it never enters a comparison. */
  private neutral(text: string) {
    let clean = text
    for (const [name, address] of Object.entries(this.job.services))
      clean = clean.replaceAll(address, `http://${name}`).replaceAll(new URL(address).host, name)
    return clean
  }

  private add(step: Omit<Step, 'n'>) {
    const full = { n: this.record.steps.length + 1, ...step }
    this.record.steps.push(full)
    // AXIOM only notices that a test is stuck because these lines stop.
    process.stdout.write(`passo ${full.n}\n`)
    return full
  }

  private async headersOf(person: string) {
    if (!person) return {}
    if (!this.support.entrar) throw new Error('A receita não ensina a entrar com uma pessoa.')
    const known = this.people.get(person)
    if (known) return known
    const entering = this.support.entrar({ pedir: this.quiet, url: this.main }, person)
    this.people.set(person, entering)
    return entering
  }

  private async send(address: string, options: Request, headers: HeaderList) {
    const [, method = 'GET', path = '/'] = /^(\S+)\s+(.+)$/s.exec(address.trim()) ?? []
    const base = options.em ? this.job.services[options.em] : this.main
    if (!base) throw new Error(`A receita não tem o serviço ${options.em}.`)
    const { body, json } = encoded(options.corpo)
    // The name of a header ignores capital letters, so the last one replaces the others.
    const all = new Headers(json ? { 'content-type': 'application/json' } : {})
    for (const [name, value] of Object.entries({ ...headers, ...options.cabecalhos }))
      all.set(name, value)
    const answer = await fetch(new URL(path, base), {
      method: method.toUpperCase(),
      headers: all,
      redirect: 'manual',
      ...(body !== undefined && { body }),
    })
    const { text, bytes } = await contentOf(answer)
    const result = { status: answer.status, corpo: read(text), cabecalhos: headersIn(answer) }
    // Out of sight, so that printing the answer does not print every byte.
    Object.defineProperty(result, 'arquivo', { value: bytes })
    return { answer, text, result, label: `${method.toUpperCase()} ${path}` }
  }

  /** Same as `pedir`, without a record. The recipe uses it to sign a person in. */
  private readonly quiet = async (address: string, options: Request = {}) => {
    const { result } = await this.send(address, options, {})
    this.asked++
    return result
  }

  /** One request. A refusal of the product is an answer, never an exception. */
  readonly pedir = async (address: string, options: Request = {}) => {
    const { corpo } = options
    const sent =
      corpo instanceof FormData
        ? '[formulário]'
        : plain(corpo instanceof URLSearchParams ? String(corpo) : corpo)
    const step = this.add({
      kind: 'pedido',
      label: address.trim().replace(/\s+/, ' '),
      who: options.como ?? '',
      sent,
      body: null,
    })
    const headers = await this.headersOf(options.como ?? '')
    const { answer, text, label, result } = await this.send(address, options, headers)
    step.label = label
    step.status = answer.status
    step.headers = Object.fromEntries(
      [...answer.headers]
        .filter(([name]) => meaningful.test(name))
        .map(([name, value]) => [name, this.neutral(value)]),
    )
    step.body = read(this.neutral(text))
    return result
  }

  /** Compare what was read with what the rule asks for. The test goes on after a refusal. */
  readonly ver = (name: string, got: unknown, wanted: unknown, rule = '') => {
    const passed = isDeepStrictEqual(plain(got), plain(wanted))
    const after = this.record.steps.length
    this.record.checks.push({ name, got: plain(got), wanted: plain(wanted), passed, rule, after })
    return passed
  }

  /** Keep a value to compare between the versions, when no rule says what it should be. */
  readonly mostrar = (name: string, value: unknown) => {
    // type rationale: the same JSON value, with the addresses of this run replaced in its texts.
    const body = JSON.parse(this.neutral(JSON.stringify(plain(value)))) as unknown
    this.add({ kind: 'valor', label: name, who: '', body })
  }

  /** Open the product in a browser, already signed in as the person. */
  readonly tela = async (path = '/', options: { como?: string } = {}) => {
    const { chromium } = await import('playwright')
    this.browser ??= await chromium.connect(this.job.browser)
    const size = { width: 1280, height: 800 }
    const context = await this.browser.newContext({
      baseURL: this.main,
      viewport: size,
      locale: 'pt-BR',
      recordVideo: { dir: this.job.folder, size },
    })
    this.contexts.push(context)
    await context.route(/^(?!https?:|data:|blob:|about:)/i, (route) => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    if (options.como) {
      if (!this.support.entrarNaTela) throw new Error('A receita não ensina a entrar na tela.')
      await this.support.entrarNaTela(
        { pagina: page, pedir: this.quiet, url: this.main },
        options.como,
      )
    }
    await page.goto(path)
    return page
  }

  private readonly seen = new Map<Page, Step[]>()

  /** Keep the picture and the whole text of a screen. `marcar` gets a red circle. */
  readonly foto = async (page: Page, name: string, options: { marcar?: Locator } = {}) => {
    const picture = `${options.marcar ? 'marcada' : 'tela'}-${this.record.steps.length + 1}.png`
    const text = await page.locator('body').ariaSnapshot()
    await circled(page, options.marcar, join(this.job.folder, picture))
    const body = this.neutral(text).split('\n')
    const step = this.add({ kind: 'tela', label: name, who: '', body, picture })
    this.seen.set(page, [...(this.seen.get(page) ?? []), step])
  }

  /** A test that only used `ver` still leaves the last state of each screen to compare. */
  private async lastScreens() {
    const pages = this.contexts.flatMap((context) => context.pages())
    for (const [index, page] of pages.entries())
      if (
        this.seen.get(page)?.at(-1)?.n !== this.record.steps.length &&
        page.url().startsWith('http')
      )
        await this.foto(page, `fim da tela ${index + 1}`)
  }

  async seed() {
    await this.support.semear?.({ pedir: this.quiet, url: this.main, servicos: this.job.services })
    if (this.asked) this.mostrar('pedidos para criar os dados iniciais', this.asked)
  }

  async run() {
    const file = pathToFileURL(this.job.test).href
    try {
      // type rationale: the file of the test, checked right below.
      const loaded = (await import(file)) as TestFile
      if (typeof loaded.default !== 'function')
        throw new Error('O arquivo precisa de `export default async (kit) => { ... }`.')
      const { pedir, ver, mostrar, tela, foto, main } = this
      const { services: servicos, prepares, old } = this.job
      if (prepares)
        this.record.handed = plain(await loaded.antes?.({ pedir, mostrar, url: main, servicos }))
      else {
        const antigo = old?.handed
        await loaded.default({ pedir, ver, mostrar, tela, foto, url: main, servicos, antigo })
      }
    } catch (error) {
      this.record.error = explain(error, file)
    }
    // The last screen also shows where a test stopped. A closed page has nothing to show.
    await this.lastScreens().catch((error: unknown) => {
      this.record.error ||= explain(error, file)
    })
    await this.close()
  }

  private async close() {
    for (const [index, context] of this.contexts.entries()) {
      const films = context.pages().map((page) => ({ page, video: page.video() }))
      await context.close()
      for (const [order, { page, video }] of films.entries()) {
        const name = `video-${index + 1}-${order + 1}.webm`
        await video?.saveAs(join(this.job.folder, name))
        this.record.videos.push(name)
        for (const step of this.seen.get(page) ?? []) step.video = name
      }
    }
    await this.browser?.close()
  }
}

/** What goes in the request. Anything that is not already a body goes as JSON. */
function encoded(value: unknown) {
  const ready =
    typeof value === 'string' ||
    value instanceof FormData ||
    value instanceof URLSearchParams ||
    value instanceof Blob ||
    value instanceof Uint8Array
  // type rationale: a `Buffer` of Node is a body, and only its generic parameter says otherwise.
  if (ready || value === undefined) return { body: value as RequestInit['body'], json: false }
  return { body: JSON.stringify(value), json: true }
}

/** Two cookies use the same header, and an object would only keep the last one. One in each line. */
function headersIn({ headers }: Response) {
  const cookies = headers.getSetCookie().join('\n')
  return { ...Object.fromEntries(headers), ...(cookies && { 'set-cookie': cookies }) }
}

/** The text of an answer, and its bytes, because an exported file may be sent back or opened. */
async function contentOf(answer: Response) {
  const bytes = Buffer.from(await answer.arrayBuffer())
  // No text has a zero byte. The size may vary with the dates inside, so it is not compared.
  const text = bytes.includes(0) ? '[arquivo binário]' : new TextDecoder().decode(bytes)
  return { bytes, text }
}

function read(text: string): unknown {
  try {
    return text === '' ? null : JSON.parse(text)
  } catch {
    return text
  }
}

/** The line that matters is the one of the test, not one inside this file. */
function explain(error: unknown, file: string) {
  const { message: raw, stack } = error instanceof Error ? error : new Error(String(error))
  // The browser client colors its messages for a terminal.
  const message = stripVTControlCharacters(raw)
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : ''
  const line = stack?.split('\n').find((text) => text.includes(file))
  const place = line?.match(/:(\d+):\d+\)?$/)?.[1]
  return `${place ? `linha ${place}: ` : ''}${message}${cause && ` (${cause})`}`.slice(0, 1500)
}

/** Entry of the child process. */
async function main(jobFile: string) {
  // type rationale: AXIOM wrote this file for this process right before starting it.
  const job = JSON.parse(readFileSync(jobFile, 'utf8')) as Job
  closeNetwork([...Object.values(job.services), job.browser])
  // type rationale: the proof of the recipe shows that this file has what it needs.
  const support = (await import(pathToFileURL(job.support).href)) as Support
  const session = new Session(job, support)
  if (job.test) await session.run()
  else await session.seed()
  session.record.ended = Date.now()
  const draft = join(job.folder, 'registro.tmp')
  writeFileSync(draft, JSON.stringify(session.record))
  // AXIOM trusts the record only when it is whole.
  renameSync(draft, join(job.folder, 'registro.json'))
}

if (process.argv[2] && process.argv[1]?.match(/kit\.[jt]s$/)) {
  await main(process.argv[2])
  // Leaving at once breaks on Windows while a connection closes. A test may also forget one open.
  setTimeout(() => process.exit(0), 1000).unref()
}
