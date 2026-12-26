import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'

import { prepareImpactSources } from '../support/axiom-impact-sources.js'
import { idIn, marketFolder, openMarket } from '../support/axiom-market.js'

/** Investigate ticket 4521 in the panel and read the page of the mission. */
async function missionPage(folder: string, impactProfile?: string) {
  const proofs = { capture: false, ...(impactProfile && { impactProfile }) }
  const market = await openMarket(join(folder, 'painel'), { proofs })
  try {
    const ticket = idIn(await market.go({ op: 'mission-receive', id: 'one' }))
    const start = { op: 'mission-start', id: ticket, effort: 'light', expected: '1' }
    const id = idIn(await market.go(start))
    await market.desk.idle()
    return await market.get('?view=mission&id=' + id)
  } finally {
    await market.close()
  }
}

test('the page of the mission shows the sources, where they came from and what they are not', async (t) => {
  const folder = marketFolder(t)
  const { file, profile } = prepareImpactSources(join(folder, 'colecao'))
  const page = await missionPage(folder, file)
  const head = profile.versions[0]?.repositories[0]?.head.slice(0, 10) ?? '?'
  const shown = [
    'Não é a versão instalada no laboratório',
    'fontes/backend/src/pagamento/estorno.ts',
    'Direto',
    'Indireto',
    head,
  ]
  for (const text of shown) assert.ok(page.includes(text), text)
  assert.ok(!page.includes(folder), 'no local path leaves the panel')
})

test('without a profile the page has no block of sources', async (t) => {
  const page = await missionPage(marketFolder(t))
  for (const text of ['impact-sources', 'Fonte sintética']) assert.ok(!page.includes(text), text)
})
