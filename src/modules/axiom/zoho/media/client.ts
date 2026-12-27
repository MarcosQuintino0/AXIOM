import type { Cipher } from '../vault-store.js'
import { type Launch, openSession, waitForLogin, withBrowser } from './browser.js'
import { collectAttachments, collectInline } from './collect.js'
import { Basket } from './image.js'
import {
  checkRefs,
  itemUrl,
  type Limits,
  LoginRequired,
  type MediaImage,
  type MediaRef,
  type MediaTarget,
} from './model.js'
import { readReleases } from './release.js'
import { removeSession, sessionExists, sessionStore } from './session.js'

/** Effects that tests replace. */
export interface MediaHost {
  launch: Launch
  cipher: Cipher
  limits: Limits
}

/** Translate a failure into a fixed text, since the original may carry addresses or cookies. */
function publicError(error: unknown, message: string, signal?: AbortSignal) {
  if (signal?.aborted) return new Error('A operação com o Zoho foi cancelada.')
  return error instanceof LoginRequired ? error : new Error(message)
}

async function guarded<T>(message: string, task: () => Promise<T>, signal?: AbortSignal) {
  try {
    return await task()
  } catch (error) {
    throw publicError(error, message, signal)
  }
}

/** Product session and item that one operation works on. */
interface Place {
  folder: string
  product: string
  target: MediaTarget
}

/** What to read from one item. A `releases` list asks for the current releases and receives them. */
export interface MediaRequest {
  target: MediaTarget
  refs: readonly MediaRef[]
  releases?: string[] | undefined
}

async function login(host: MediaHost, place: Place, signal: AbortSignal) {
  const { cipher, launch, limits } = host
  const { folder, product, target } = place
  const store = sessionStore(folder, product, target, cipher)
  signal.throwIfAborted()
  await store.probe()
  const session = await withBrowser(launch, false, signal, async (browser) => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: null })
    const page = await context.newPage()
    await page.goto(itemUrl(target, 'details'), {
      waitUntil: 'domcontentloaded',
      timeout: limits.pageMs,
    })
    return waitForLogin(context, target, limits, signal)
  })
  await store.save(session, signal)
}

async function read(host: MediaHost, place: Place & MediaRequest, signal: AbortSignal) {
  const { cipher, launch, limits } = host
  const { folder, product, target, refs, releases } = place
  const store = sessionStore(folder, product, target, cipher)
  checkRefs(refs, limits)
  signal.throwIfAborted()
  if (!refs.length && !releases) return []
  const session = await store.read()
  return withBrowser(launch, true, signal, async (browser) => {
    const basket = new Basket(refs, limits)
    const context = await openSession(browser, session)
    const run = { context, target, basket, limits, signal }
    await collectAttachments(run)
    await collectInline(run)
    if (releases) releases.push(...(await readReleases(run)))
    return basket.list()
  })
}

const bounded = (signal: AbortSignal, ms: number) =>
  AbortSignal.any([signal, AbortSignal.timeout(ms)])

/** Build the media operations over a browser and a cipher. Nothing starts until a call. */
export function mediaClient(host: MediaHost) {
  const { limits } = host
  return {
    loginMedia: (
      folder: string,
      product: string,
      target: MediaTarget,
      signal: AbortSignal,
    ): Promise<void> =>
      guarded(
        'Não foi possível concluir o login no Zoho.',
        () => login(host, { folder, product, target }, bounded(signal, limits.loginMs)),
        signal,
      ),
    readMedia: (
      folder: string,
      product: string,
      request: MediaRequest,
      signal: AbortSignal,
    ): Promise<MediaImage[]> =>
      guarded(
        'Não foi possível ler as imagens do Zoho.',
        () =>
          read(
            host,
            { ...request, refs: [...request.refs], folder, product },
            bounded(signal, limits.readMs),
          ),
        signal,
      ),
    forgetMedia: (folder: string, product: string): Promise<void> =>
      guarded('Não foi possível remover a sessão do Zoho.', () => removeSession(folder, product)),
    hasMediaSession: (folder: string, product: string): Promise<boolean> =>
      guarded('Não foi possível consultar a sessão do Zoho.', () => sessionExists(folder, product)),
  }
}
