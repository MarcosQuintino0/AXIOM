import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { Center } from '../../src/modules/axiom/center.js'
import { serve } from '../../src/modules/axiom/server.js'
import type { Options } from '../../src/modules/axiom/workspace.js'
import {
  deliver,
  deskHome,
  type Investigate,
  sampleDefect,
  sampleReport,
} from '../support/investigate-desk.js'

async function panel(context: TestContext, options: Partial<Options>, recipe = true) {
  const { space, opened } = deskHome(context, recipe)
  const server = await serve(new Center(space(options)), 0, 'root')
  // The server closes the space that it serves.
  opened.splice(0, 1, server)
  const address = server.url + 'p/alpha/'
  const open = (query: string, headers: Record<string, string> = {}) =>
    fetch(address + query, { headers })
  const main = async (query: string) => {
    const html = await (await open(query)).text()
    return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  }
  const csrf = /name="csrf" value="([^"]+)"/.exec(await main('?view=investigate'))?.[1] ?? ''
  const send = (op: string, more: Record<string, string> = {}) =>
    fetch(address, {
      method: 'POST',
      headers: { origin: new URL(address).origin, referer: address + '?view=investigate' },
      body: new URLSearchParams({ csrf, op, id: '', ...more }),
      redirect: 'manual',
    })
  const follow = async (op: string, more: Record<string, string> = {}) => {
    const reply = await send(op, more)
    assert.equal(reply.status, 303, op)
    return new URL(reply.headers.get('location') ?? '', address).search
  }
  const settled = async (query: string) => {
    for (let turn = 0; turn < 300; turn++) {
      const html = await main(query)
      if (!/<main[^>]* data-live="true"/.test(html)) return html
      await wait(10)
    }
    throw new Error('the page never settled')
  }
  return { open, main, send, follow, settled }
}
const scripted = (change: Parameters<typeof sampleReport>[0] = {}): Investigate => {
  return async (request, settings) => {
    settings?.onProgress?.('Testando: <i>carrinho</i>')
    return deliver(request, sampleReport(change))
  }
}
const position = (html: string, ...texts: string[]) =>
  texts.map((text) => {
    const at = html.indexOf(text)
    assert.ok(at >= 0, text)
    return at
  })

test('one field starts an investigation and its page ends with the opinion', async (context) => {
  const { main, follow, settled, open } = await panel(context, {
    investigate: { investigate: scripted({ kind: 'procura', verdict: 'responder' }) },
  })
  const first = await main('?view=investigate')
  assert.match(first, /O que você quer investigar\?[\s\S]*Nenhuma investigação ainda/)
  assert.doesNotMatch(first, / disabled|O que falta/)
  const menu = await (await open('')).text()
  assert.match(menu, /href="\?view=investigate"[^>]*>[\s\S]*?Investigações/)

  const query = await follow('investigate', { request: 'procure bugs <b>aqui</b>' })
  assert.match(query, /^\?view=investigate-run&id=\d{8}-\d{6}-[0-9a-f]{4}$/)
  const html = await settled(query)
  assert.match(html, /<h1[^>]*>procure bugs &lt;b&gt;aqui&lt;\/b&gt;<\/h1>/)
  const order = position(
    html,
    '1 defeito encontrado</h2>',
    'O total &lt;b&gt;ignora&lt;/b&gt; a quantidade</h2>',
    'Suspeitas, sem prova',
    'O que foi pedido (1)',
    'Testes feitos (1)',
    'Testes descartados e por quê (1)',
    'O que não foi testado (4)',
  )
  assert.deepEqual(
    order,
    order.toSorted((a, b) => a - b),
  )
  assert.match(html, /Novo, nasceu nesta entrega/)
  assert.match(html, /Esperado<\/small><strong>20<[\s\S]*Obtido<\/small><strong>10</)
  assert.match(html, /Na versão anterior estava certo: 20\./)
  assert.match(html, /POST \/itens como ana, 3 vezes → 201 \(3\)/)
  assert.match(html, /tinha nesses testes e sumiu[\s\S]*desconto sumiu \(era 5\)/)
  assert.match(html, /O que saiu e por que está certo \(1\)[\s\S]*iguais \(passos 2, 4\)/)
  assert.match(
    html,
    /Fuso &lt;b&gt;errado&lt;\/b&gt;[\s\S]*Lido no código[\s\S]*Ficou sem prova: O relógio é fixo/,
  )
  assert.match(html, /Onde a mudança chega \(2\), 1 sem o teste a fundo que pedia/)
  assert.match(html, /Nota fiscal[\s\S]*Pedia teste a fundo, e só o código foi lido/)
  assert.match(html, /Funciona, e já funcionava antes/)
  assert.match(html, /1 teste feito, 1 deles guardados de outras investigações, em/)
  assert.match(html, /US\$ 0,62 estimados/)
  assert.match(html, /Testando: &lt;i&gt;carrinho/)
  assert.doesNotMatch(html, /<b>|<i>carrinho/)
  assert.match(await main('?view=investigate'), /Já investigado[\s\S]*1 defeito encontrado/)
})

test('the picture and the video come from the folder, with the limits of the panel', async (context) => {
  const { follow, settled, open } = await panel(context, {
    investigate: { investigate: scripted() },
  })
  const html = await settled(await follow('investigate', { request: 'carrinho' }))
  const addresses = [...html.matchAll(/src="(\?view=investigate-file[^"]+)"/g)].map(([, src]) =>
    (src ?? '').replaceAll('&amp;', '&'),
  )
  const [picture = ''] = addresses
  const video = addresses.find((address) => address.endsWith('.webm')) ?? ''
  assert.match(decodeURIComponent(picture), /-entregue-1\/marcada-3\.png$/)
  const image = await open(picture)
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.equal(image.headers.get('cross-origin-resource-policy'), 'same-origin')
  const policy = image.headers.get('content-security-policy') ?? ''
  assert.match(policy, /default-src 'none'.*media-src 'self'/)
  assert.equal(await image.text(), 'PICTURE')
  const part = await open(video, { range: 'bytes=0-4' })
  assert.deepEqual([part.status, await part.text()], [206, 'VIDEO'])
  for (const path of ['parecer.json', 'provas/registro.json', '../pedido.json']) {
    const refused = await open(picture.replace(/file=.*$/, 'file=' + encodeURIComponent(path)))
    assert.equal(refused.status, 404, path)
  }
})

test('without a recipe the button is locked and says what is missing', async (context) => {
  const { main, send, follow } = await panel(context, { allowAssistant: false }, false)
  const html = await main('?view=investigate')
  assert.match(html, /O que falta para investigar[\s\S]*Falta a receita[\s\S]*AXIOM_AGENTS=1/)
  assert.match(html, /<fieldset class="v2-guarded" disabled aria-describedby="falta">/)
  const refused = await main(await follow('investigate', { request: 'meu <texto>' }))
  assert.match(refused, />meu &lt;texto&gt;<\/textarea>/, 'the text is not lost')
  assert.equal((await send('investigate-other')).status, 409)
  assert.match(await main('?view=investigate-run&id=..'), /Investigação não encontrada/)
})

test('the person follows, cancels and asks again', async (context) => {
  let turns = 0
  const investigate: Investigate = async (request, settings) => {
    settings?.onProgress?.('Subindo as versões do produto')
    if (++turns > 1) return deliver(request, sampleReport({ verdict: 'aprovar', defects: [] }))
    return new Promise((_resolve, reject) => {
      settings?.signal?.addEventListener('abort', () => reject(new Error('stop')), { once: true })
    })
  }
  const { main, follow, settled } = await panel(context, { investigate: { investigate } })
  const query = await follow('investigate', { request: 'carrinho' })
  await wait(30)
  const live = await main(query)
  assert.match(live, /data-live="true"[\s\S]*Em andamento[\s\S]*Subindo as versões do produto/)
  assert.match(live, /value="investigate-cancel"/)
  const id = new URLSearchParams(query).get('id') ?? ''
  assert.equal(await follow('investigate-cancel', { id }), query)
  const ended = await settled(query)
  assert.match(ended, /Cancelada antes do parecer[\s\S]*value="investigate-again"/)
  const again = await follow('investigate-again', { id })
  assert.notEqual(again, query)
  assert.match(await settled(again), /Aprovado<\/h2>/)
})

test('a doubt of the record and a decision of a person are never hidden', async (context) => {
  const caution = sampleDefect({ title: 'Perde o sublinhado', origin: 'mudou' })
  const defects = [sampleDefect({ evidence: undefined, origin: 'antes' })]
  const pendingReport = { verdict: 'aprovar', defects, cautions: [caution], tests: [], items: [] }
  const { follow, settled } = await panel(context, {
    investigate: {
      investigate: async (request) =>
        deliver(
          request,
          request.request === 'dúvida'
            ? sampleReport({ verdict: 'inconclusivo', written: 'aprovar' })
            : sampleReport({ ...pendingReport, verdict: 'aprovar' }),
        ),
    },
  })
  const unsure = await settled(await follow('investigate', { request: 'dúvida' }))
  assert.match(
    unsure,
    /Inconclusivo<\/h2>[\s\S]*A IA concluiu “Aprovado com ressalva”[\s\S]*Nenhum teste mostrou/,
  )
  const pending = await settled(await follow('investigate', { request: 'ressalva' }))
  assert.match(pending, /tone-warn[\s\S]*Aprovado com ressalva<\/h2>/)
  assert.match(pending, /Falha nas duas versões[\s\S]*O registro desta prova não foi encontrado/)
  assert.match(pending, /Para decidir[\s\S]*Antes também estava errado, com outro resultado/)
  assert.doesNotMatch(pending, /Testes feitos \(|O que foi pedido \(/)
})
