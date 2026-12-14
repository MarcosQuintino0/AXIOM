import { mkdir, mkdtemp } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { APIRequest, Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright'

import {
  clockTime,
  errorMessage,
  isSessionName,
  requiredString,
  viewportSize,
  withinTime,
} from './browser-operation.js'
import {
  allowsResponseRedirect,
  installNetworkPolicy,
  localUrl,
  lookupLoopback,
  originProxy,
} from './browser-origin.js'
import type {
  BrowserLog,
  ExperimentResult,
  ExperimentStep,
  OpenSession,
  SessionName,
} from './browser-types.js'
import { createNetworkControls } from './network-controls.js'

const sessionOptions = ['timezoneId', 'time', 'width', 'height']

interface BrowserSession {
  name: SessionName
  network: OpenSession['network']
  context?: BrowserContext
  traceStarted?: boolean
  page?: Page
}

function sessionConfiguration(config: ExperimentStep) {
  const viewport =
    config.width !== undefined || config.height !== undefined ? viewportSize(config) : undefined
  const timezoneId =
    config.timezoneId === undefined ? undefined : requiredString(config.timezoneId, 'timezoneId')
  const time = config.time === undefined ? undefined : clockTime(config.time)
  const options: BrowserContextOptions = {
    acceptDownloads: true,
    serviceWorkers: 'block',
    ignoreHTTPSErrors: true,
    ...(timezoneId === undefined ? {} : { timezoneId }),
    ...(viewport === undefined ? {} : { viewport }),
  }
  return { options, time }
}

/** Owns the origin, browser, and independent sessions, including partially opened resources. */
export class BrowserRuntime {
  readonly sessions = new Map<SessionName, BrowserSession>()
  base: URL | undefined
  directory: string | undefined
  browser: Browser | undefined
  proxy: Server | undefined
  active: BrowserSession | undefined
  private requestClient: APIRequest | undefined
  private proxyAddress: string | undefined

  constructor(
    private readonly started: number,
    private readonly timeoutMs: number,
    private readonly log: BrowserLog,
  ) {}

  private remaining(): number {
    const milliseconds = Math.ceil(this.timeoutMs - (performance.now() - this.started))
    if (milliseconds < 1) throw new Error('Experiment time budget exhausted')
    return milliseconds
  }

  /** Limits an individual action by both its cap and the experiment's remaining budget. */
  stepTimeout(): number {
    return Math.min(this.remaining(), 4500)
  }

  /** Prepares the authorized origin, evidence directory, proxy, and Chromium. */
  async start(url: unknown, outDir: string | undefined) {
    const base = localUrl(url)
    this.base = base
    const localLookup = await lookupLoopback(base)
    const directory = outDir ? resolve(outDir) : await mkdtemp(join(tmpdir(), 'qa-experiment-'))
    this.directory = directory
    await mkdir(directory, { recursive: true })
    const { chromium, request } = await import('playwright')
    this.requestClient = request
    this.proxy = await originProxy(base, localLookup, this.log)
    const address = this.proxy.address()
    if (!address || typeof address === 'string')
      throw new Error('Loopback proxy did not expose a port')
    this.proxyAddress = `127.0.0.1:${address.port}`
    this.browser = await chromium.launch({
      headless: true,
      timeout: this.remaining(),
      args: [
        `--proxy-server=${this.proxyAddress}`,
        '--proxy-bypass-list=<-loopback>',
        '--disable-quic',
        '--dns-prefetch-disable',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    })
    return { base, directory }
  }

  private async openSession(name: SessionName, config: ExperimentStep) {
    const { base, browser, requestClient, proxyAddress } = this
    if (!base || !browser || !requestClient || !proxyAddress)
      throw new Error('Browser setup incomplete')
    const { options, time } = sessionConfiguration(config)
    const log: BrowserLog = (type, message) =>
      this.log(type, name === 'primary' ? message : `[${name}] ${message}`)
    const network = createNetworkControls({
      resolveUrl: (url) => localUrl(url, base),
      remaining: () => this.remaining(),
      log,
      canRedirect: (response, url) => allowsResponseRedirect(response, url, base, log),
      // The routed response supplies cookies to Chromium.
      openRequestClient: () =>
        requestClient.newContext({
          proxy: { server: `http://${proxyAddress}` },
          ignoreHTTPSErrors: true,
        }),
    })
    const session: BrowserSession = { name, network }
    this.active = session
    this.sessions.set(name, session)
    const context = await browser.newContext(options)
    session.context = context
    await installNetworkPolicy(context, base, log, network)
    await context.tracing.start({ screenshots: true, snapshots: true })
    session.traceStarted = true
    const page = await context.newPage()
    session.page = page
    page.on('console', (message) => log(`console-${message.type()}`, message.text()))
    page.on('pageerror', (error) => log('page-error', error.message))
    if (time) await page.clock.setFixedTime(time)
    await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: this.stepTimeout() })
  }

  /** Opens an independent session or switches to an existing session without changing its options. */
  async selectSession(name: unknown, step: ExperimentStep, timeout: number): Promise<void> {
    if (!isSessionName(name)) throw new Error('session.name must be primary or secondary')
    const existing = this.sessions.get(name)
    if (!existing) {
      await withinTime(this.openSession(name, step), timeout)
      return
    }
    if (sessionOptions.some((option) => Object.hasOwn(step, option)))
      throw new Error('Session options are only available when opening a session')
    this.active = existing
  }

  /** Returns an active session suitable for action execution or snapshotting. */
  currentSession(): OpenSession {
    const { page, context, network } = this.active ?? {}
    if (!page || !context || !network) throw new Error('No browser session is open')
    return { page, context, network }
  }

  /** Fails the experiment if a configured network control remains incomplete. */
  verifyNetwork(): void {
    for (const { network } of this.sessions.values()) network.verifyCompleted()
  }

  /** Collects all incomplete network controls alongside a failed assertion. */
  pendingNetwork(): ExperimentResult['unsettledNetwork'] {
    const pending: NonNullable<ExperimentResult['unsettledNetwork']> = []
    for (const [session, { network }] of this.sessions) {
      try {
        network.verifyCompleted()
      } catch (cause) {
        pending.push({ session, message: errorMessage(cause) })
      }
    }
    return pending.length ? pending : undefined
  }
}
