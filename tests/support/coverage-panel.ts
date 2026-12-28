/** The real panel over the synthetic product, with a small client that behaves like a browser form. */
import assert from 'node:assert/strict'
import { type TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import type { Coverage, CoverageOptions } from '../../src/modules/axiom/coverage/engine.js'
import { serve } from '../../src/modules/axiom/server.js'
import { openShop, type Sandbox, sandbox } from './coverage-product.js'

export interface CoveragePanel {
  url: string
  box: Sandbox
  map: Coverage
  /** Page of the panel, such as `view=coverage`. */
  get: (query: string) => Promise<string>
  /** Send a form from a page and return the page that opens after it. */
  post: (
    fields: Record<string, string> | [string, string][],
    from?: string,
  ) => Promise<{ html: string; query: URLSearchParams }>
}

/** The page without its stylesheet, so that a failed assertion can be read. */
const readable = (html: string) => html.replace(/<style>[^]*?<\/style>/, '')

/** Text of an attribute as the browser reads it. */
export const decoded = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')

/** What the real form of these fields says that it was showing. A page without it has nothing. */
const seenIn = (html: string, sent: URLSearchParams) => {
  const form = (html.match(/<form [^]*?<\/form>/g) ?? []).find((entry) =>
    ['op', 'id', 'file', 'title', 'accepted'].every((name) => {
      const own = new RegExp(`name="${name}" value="([^"]*)"`).exec(entry)?.[1]
      return decoded(own ?? '') === (sent.get(name) ?? '')
    }),
  )
  return /name="seen" value="([^"]*)"/.exec(form ?? '')?.[1]
}

/** Version that the form of an operation carries in a page, read from its real markup. */
const shownIn = (html: string, op = '') => {
  const forms = (html.match(/<form [^]*?<\/form>/g) ?? []).map((form) => ({
    own: form.includes(`name="op" value="${op}"`),
    shown: /name="shown" value="([^"]*)"/.exec(form)?.[1],
  }))
  const found = forms.find(({ own }) => own) ?? forms.find(({ shown }) => shown !== undefined)
  return found?.shown === undefined ? undefined : decoded(found.shown)
}

/** Serve the panel until the test ends. Nothing reaches the network. */
export async function coveragePanel(
  context: TestContext,
  options: CoverageOptions & { base?: string; allowed?: boolean } = {},
  prepare?: (box: Sandbox) => void,
): Promise<CoveragePanel> {
  const box = sandbox()
  prepare?.(box)
  const space = openShop(box, options)
  const panel = await serve(new Center(space), 0, 'root')
  context.after(async () => {
    await panel.close()
    box.dispose()
  })
  const { coverage } = space
  assert.ok(coverage)
  const get = async (query: string) => {
    const response = await fetch(`${panel.url}?${query}`)
    assert.equal(response.status, 200, query)
    return readable(await response.text())
  }
  const post: CoveragePanel['post'] = async (fields, from = 'view=coverage') => {
    const page = await get(from)
    const key = /<script nonce="([^"]+)"/.exec(page)?.[1] ?? ''
    const sent = new URLSearchParams(fields)
    const op = sent.get('op') ?? undefined
    // A page without the form still has the version in the form of the sources.
    const shown = shownIn(page, op) ?? shownIn(await get('view=coverage-setup'), op)
    assert.ok(shown !== undefined, `${op}: the form does not carry the version`)
    const seen = seenIn(page, sent)
    if (seen !== undefined && !sent.has('seen')) sent.set('seen', seen)
    const response = await fetch(panel.url, {
      method: 'POST',
      headers: { origin: new URL(panel.url).origin, referer: `${panel.url}?${from}` },
      body: new URLSearchParams([['csrf', key], ['shown', shown], ...sent]),
    })
    assert.equal(response.status, 200, JSON.stringify(fields))
    return { html: readable(await response.text()), query: new URL(response.url).searchParams }
  }
  return { url: panel.url, box, map: coverage, get, post }
}

/** Fields of the form that starts the map of the synthetic product with every source. */
export const startFields = (version = '2.4.0'): [string, string][] => [
  ['op', 'coverage-start'],
  ['id', ''],
  ['version', version],
  ...['frontend', 'documents', 'contract', 'tickets'].map((name): [string, string] => [
    'picked',
    name,
  ]),
]
