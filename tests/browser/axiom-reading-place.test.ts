import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chromium } from 'playwright'

import { detailScript } from '../../src/modules/axiom/design/v2-detail-script.js'

test('an update between the visible heading and its open answer keeps the answer in place', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.setContent(`
    <style>body{margin:0}main{padding:1000px 0}p,pre,summary{margin:0;line-height:24px}</style>
    <main><div data-part="agents">
      <p>Agente</p>
      <details id="turn-1" open><summary>Resposta integral</summary><pre>O que o agente escreveu</pre></details>
    </div></main>`)
  await page.addScriptTag({ content: detailScript })
  const answer = page.locator('#turn-1 pre')
  const top = () => answer.evaluate((item) => item.getBoundingClientRect().top)
  await answer.evaluate((item) => scrollBy(0, item.getBoundingClientRect().top - 100))
  assert.equal(await top(), 100)
  await page.addScriptTag({
    content: `
    const oldPage = document.querySelector('main')
    const updated = oldPage.cloneNode(true)
    updated.querySelector('details').open = false
    updated.querySelector('p').insertAdjacentHTML('afterend','<p>Mais uma execução concluída</p>')
    followParts(oldPage, updated)
  `,
  })
  assert.equal(await top(), 100)
  assert.equal(await page.locator('#turn-1').getAttribute('open'), '')
})
