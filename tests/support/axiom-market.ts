import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { type MarketOptions, marketSpace } from '../../src/modules/axiom/market.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

/** A folder removed only after every hook registered later has finished. */
export function marketFolder(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-market-'))
  context.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  return folder
}

/** The panel with the clinic and the simulation, as the demonstration starts them. */
export async function openMarket(folder: string, extra: Partial<MarketOptions> = {}) {
  const clinic = await laboratory()
  const options = { folder, allowAssistant: false, delay: 1, ...extra }
  const market = marketSpace(options)
  const { desk } = market.options
  assert.ok(desk)
  const root = new Workspace(clinic.profile, { ...options, demo: true })
  const panel = await serve(new Center(root, undefined, market))
  const origin = new URL(panel.url).origin
  const address = panel.url + 'p/mercado-demo/'
  const policy = (await fetch(address)).headers.get('content-security-policy') ?? ''
  const csrf = /'nonce-([^']+)'/.exec(policy)?.[1]
  assert.ok(csrf)
  const post = (fields: Record<string, string>, headers: Record<string, string> = {}) =>
    fetch(address, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, ...headers },
      body: new URLSearchParams({ csrf, ...fields }),
    })
  return {
    desk,
    /** Workspace of the simulation, beside the clinic in `root`. */
    space: market,
    root,
    url: panel.url,
    address,
    post,
    async get(query = '') {
      const answer = await fetch(address + query)
      assert.equal(answer.status, 200, query)
      return answer.text()
    },
    /** Send a form that must be accepted and return the query of the page that opens. */
    async go(fields: Record<string, string>) {
      const answer = await post(fields)
      assert.equal(answer.status, 303, JSON.stringify(fields))
      const query = new URL(answer.headers.get('location') ?? '', address).search
      assert.doesNotMatch(query, /notice=/, `refused: ${JSON.stringify(fields)}`)
      return query
    },
    async close() {
      await panel.close()
      clinic.close()
    },
  }
}

/** Value of a query field in the address returned by an operation. */
export function idIn(query: string) {
  const id = new URLSearchParams(query).get('id')
  assert.ok(id)
  return id
}
