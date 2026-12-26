/* The browser of one capture: it opens the product, acts on it and records what is shown. */
import { createHash } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join as joinPath } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

import type { Browser, BrowserContext, Page } from 'playwright'

import { esc } from '../../design/html.js'
import type { CaptureMedia, CaptureMoment, CaptureOptions } from './model.js'
import { accessHeader, type ProductServer } from './server.js'
import { captionColors, captionHeight } from './tokens.js'

/** Size of the page, of the screenshots and of the video. */
export const viewport = { width: 1280, height: 720 }
const videoFile = 'video.webm'
const moments: Readonly<Record<CaptureMoment, string>> = {
  before: 'antes',
  answer: 'resposta',
  after: 'depois',
  result: 'resultado',
}
/** Which execution the recording belongs to. */
export interface RunTag {
  /** Such as `Repetição · execução 2 · dados novos`. */
  run: string
  repeats: boolean
  about: string
}
export type Tone = 'neutral' | 'good' | 'bad' | 'unsure'
export interface Caption {
  text: string
  /** Second line, for what the first one does not prove. */
  detail?: string
  tone?: Tone
}

/**
 * The bar stays at the top, because the controls of a video player cover the bottom.
 */
function captionHtml({ run, repeats, about }: RunTag, caption: Caption): string {
  const { text, detail = '', tone = 'neutral' } = caption
  const { surface, repeat, neutral } = captionColors
  const mark = repeats
    ? `background:${repeat};color:${surface}`
    : `border:1px solid ${neutral};color:${neutral}`
  return `<div style="position:fixed;left:0;right:0;top:0;height:${captionHeight}px;padding:9px 32px;box-sizing:border-box;overflow:hidden;background:${surface};color:${captionColors.text};border-bottom:5px solid ${captionColors[tone]};font-family:system-ui,sans-serif">
<div style="display:flex;align-items:center;gap:14px;font-size:17px;color:${captionColors.detail}"><b style="padding:1px 12px;border-radius:99px;${mark}">${esc(run)}</b>${esc(about)}</div>
<div style="margin-top:5px;font-size:27px;font-weight:600;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(text)}</div>
<div style="margin-top:2px;font-size:21px;line-height:1.2;max-height:51px;overflow:hidden;color:${captionColors.detail}">${esc(detail)}</div></div>`
}

/** Wait for some work, but never longer than the limit or after the signal. */
export async function within<T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  // The work may fail after nobody waits for it any more.
  work.catch(() => undefined)
  const timer = new AbortController()
  const limit = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal
  const late = pause(ms, undefined, { signal: limit }).then(() => {
    throw new Error('A tela demorou mais do que o limite.')
  })
  late.catch(() => undefined)
  try {
    return await Promise.race([work, late])
  } finally {
    timer.abort()
  }
}

const describe = (body: Buffer) => ({
  bytes: body.length,
  sha256: createHash('sha256').update(body).digest('hex'),
})

/** Write a file of the capture and describe it. */
export async function keepJson(folder: string, file: string, value: object): Promise<CaptureMedia> {
  const body = Buffer.from(JSON.stringify(value, undefined, 2))
  await writeFile(joinPath(folder, file), body, { flag: 'wx', mode: 0o600 })
  return { kind: 'trace', file, mime: 'application/json', ...describe(body) }
}

type StageOptions = Pick<CaptureOptions, 'folder' | 'signal' | 'pace' | 'patienceMs' | 'video'>

/** Let the page reach only the local product of this capture. */
async function prepareContext(browser: Browser, server: ProductServer): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport,
    locale: 'pt-BR',
    serviceWorkers: 'block',
    acceptDownloads: false,
    extraHTTPHeaders: { [accessHeader]: server.token },
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === server.origin ? route.continue() : route.abort(),
  )
  await context.routeWebSocket('**/*', (socket) => socket.close())
  return context
}

export class Stage {
  readonly media: CaptureMedia[] = []
  private videoStart: number | undefined
  private overlay: { dispose(): Promise<void> } | undefined
  private readonly pace: number

  private constructor(
    private readonly browser: Browser,
    private readonly page: Page,
    private readonly origin: string,
    private readonly options: StageOptions,
  ) {
    this.pace = options.pace ?? 1
  }
  static async open(browser: Browser, server: ProductServer, options: StageOptions) {
    const context = await prepareContext(browser, server)
    const page = await context.newPage()
    page.setDefaultTimeout(options.patienceMs ?? 8000)
    return new Stage(browser, page, server.origin, options)
  }

  /** Start the video. Without the encoder of Playwright, only the screenshots remain. */
  async record(): Promise<boolean> {
    const { screencast } = this.page
    try {
      await screencast.start({ path: joinPath(this.options.folder, videoFile), size: viewport })
      this.videoStart = performance.now()
    } catch {
      this.videoStart = undefined
    }
    await screencast.showActions({
      duration: Math.round(700 * this.pace),
      style: {
        title: 'display:none',
        point: 'width:40px;height:40px;border-radius:50%;background:' + captionColors.point,
        highlight: `outline:3px solid ${captionColors.target};outline-offset:3px;border-radius:7px`,
      },
    })
    return this.videoStart !== undefined
  }
  /** Current position in the video, in milliseconds. */
  position(): number | undefined {
    return this.videoStart === undefined
      ? undefined
      : Math.round(performance.now() - this.videoStart)
  }

  /** Replace the caption. It is drawn over the page and is not part of the product. */
  async caption(tag: RunTag, caption: Caption): Promise<void> {
    const previous = this.overlay
    this.overlay = await this.page.screencast.showOverlay(captionHtml(tag, caption))
    await previous?.dispose()
  }
  async visit(path: string): Promise<void> {
    await this.page.goto(this.origin + path, { waitUntil: 'load' })
  }
  /** Time for a person to read, in milliseconds of the video. */
  async read(ms: number): Promise<void> {
    const { signal } = this.options
    await pause(Math.round(ms * this.pace), undefined, signal ? { signal } : {})
  }
  /** Type into a field of a form as a person does. */
  async type(form: string, name: string, text: string): Promise<void> {
    const field = this.page.locator(`${form} input[name="${name}"]`)
    if ((await field.inputValue()) !== '') {
      await field.fill(text)
      return
    }
    const delay = Math.min(45, 1800 / Math.max(text.length, 1)) * this.pace
    await field.pressSequentially(text, { delay, timeout: 20_000 })
  }
  async click(target: string): Promise<void> {
    await this.page.locator(target).click()
  }
  /** Click something that opens another page and wait for it. */
  async follow(target: string): Promise<void> {
    await Promise.all([this.page.waitForEvent('load'), this.click(target)])
  }
  /** Wait until every request of the form has an answer. Returns how many were accepted. */
  async answered(): Promise<number> {
    const box = this.page.locator('#respostas[data-pronto]')
    await box.waitFor()
    return box.locator('li[data-estado=aceito]').count()
  }

  async shoot(step: number, moment: CaptureMoment): Promise<void> {
    const file = `passo-${String(step).padStart(2, '0')}-${moments[moment]}.png`
    const body = await this.page.screenshot({ path: joinPath(this.options.folder, file) })
    const image = { kind: 'screenshot', file, mime: 'image/png', ...describe(body) } as const
    this.media.push({ ...image, ...viewport, step, moment })
  }

  /** Close everything. Returns whether the video is complete. */
  async close(): Promise<boolean> {
    const kept = await this.saveVideo().catch(() => false)
    if (!kept) await rm(joinPath(this.options.folder, videoFile), { force: true, maxRetries: 3 })
    return kept
  }
  private async saveVideo(): Promise<boolean> {
    try {
      if (this.videoStart === undefined) return false
      await within(this.page.screencast.stop(), 15_000)
    } finally {
      await within(this.browser.close(), 10_000).catch(() => undefined)
    }
    const body = await readFile(joinPath(this.options.folder, videoFile))
    // Every WebM file starts with this mark. An interrupted encoder leaves an empty file.
    if (body.length < 1000 || body.readUInt32BE(0) !== 0x1a45dfa3) return false
    const video = { kind: 'video', file: videoFile, mime: 'video/webm', ...describe(body) } as const
    this.media.unshift({ ...video, ...viewport })
    return true
  }
}
