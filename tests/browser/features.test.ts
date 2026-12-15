import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { chromium, type Locator, type Page } from 'playwright'

import { buildFeatureMap } from '../../scripts/observatory/features/model.js'
import type { Feature, FeatureMap } from '../../scripts/observatory/features/types.js'
import { renderFeatures } from '../../scripts/observatory/features/view/index.js'
import { present } from '../support/fixtures.js'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const widths = { desktop: 1360, small: 320, mobile: 390 }
const areas = ['Planejar', 'Investigar', 'Validar', 'Prevenir regressões', 'Evoluir o projeto']
const journeyLabels = ['Do bug à regressão', 'Da mudança ao teste', 'Da lacuna à evidência']

async function openMap(t: TestContext, map: FeatureMap, width = widths.desktop): Promise<Page> {
  const html = renderFeatures(map)
  const directory = mkdtempSync(join(tmpdir(), 'qa-features-'))
  const file = join(directory, 'features.html')
  writeFileSync(file, html)
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const page = await browser.newPage({
    javaScriptEnabled: false,
    offline: true,
    viewport: { width, height: width === widths.desktop ? 990 : 844 },
  })
  page.setDefaultTimeout(2500)
  const external: string[] = []
  const errors: string[] = []
  page.on('request', (request) => {
    if (/^https?:/i.test(request.url())) external.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  t.after(() => {
    assert.deepEqual(external, [], 'The offline page must not request remote assets')
    assert.deepEqual(errors, [])
  })
  await page.goto(pathToFileURL(file).href)
  return page
}

function hashLink(scope: Page | Locator, target: string): Locator {
  return scope.locator(`a[href="#${target}"]`)
}

function panel(page: Page, id: string): Locator {
  return page.locator(`[id="${id}"]`)
}

async function follow(page: Page, link: Locator, target: string): Promise<Locator> {
  await link.click()
  await page.waitForURL((url) => url.hash === '#' + target)
  const destination = panel(page, target)
  assert.ok(await destination.isVisible(), `Fragment #${target} must expose its content`)
  return destination
}

async function returnTo(page: Page, id: string) {
  await page.goBack()
  await page.waitForURL((url) => url.hash === '#' + id)
  assert.ok(await panel(page, id).isVisible(), `Browser history must restore #${id}`)
}

async function switchView(page: Page, label: string, id: string): Promise<Locator> {
  const nav = page.getByRole('navigation', { name: 'Áreas do mapa' })
  return follow(page, nav.getByRole('link', { name: label, exact: true }), id)
}

async function fragmentIntegrity(page: Page) {
  const result = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((item) => item.id)
    const fragments = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].map(
      (item) => decodeURIComponent(item.hash.slice(1)),
    )
    return {
      duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index),
      brokenLinks: fragments.filter((id) => !id || !ids.includes(id)),
    }
  })
  assert.deepEqual(result, { duplicateIds: [], brokenLinks: [] })
}

async function noHorizontalOverflow(page: Page) {
  const size = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  assert.equal(size.content, size.viewport, `At ${size.viewport}px on ${page.url()}`)
}

async function includesText(content: Locator, expected: string, message = expected) {
  const text = await content.innerText()
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  assert.ok(normalize(text).includes(normalize(expected)), message)
}

async function revealTools(detail: Locator, skill: Feature) {
  const toggle = detail.locator('summary').filter({ hasText: /ferramentas?/i })
  if (skill.tools.length > 0) {
    await toggle.click()
    for (const tool of skill.tools) {
      assert.ok(await detail.getByText(tool, { exact: true }).isVisible(), `${skill.name}: ${tool}`)
    }
  } else {
    if (await toggle.isVisible()) await toggle.click()
    assert.match(await detail.innerText(), /(?:nenhuma|sem) ferramenta/i)
  }
}

test('the offline desktop tree exposes every feature, example, tool and suggested destination', async (t) => {
  const map = buildFeatureMap(repository)
  const page = await openMap(t, map)
  const tree = await switchView(page, 'Árvore', 'arvore')
  assert.equal(await page.locator('html').getAttribute('lang'), 'pt-BR')
  assert.match(
    await page.getByRole('heading', { level: 1 }).innerText(),
    /mapa de funcionalidades/i,
  )
  assert.match(
    await page.locator('body').innerText(),
    new RegExp(`\\b${map.skills.length} skills\\b`),
  )
  assert.match(
    await page.locator('body').innerText(),
    new RegExp(`\\b${map.tools.length} ferramentas\\b`),
  )
  for (const area of areas)
    assert.ok(await tree.getByText(area, { exact: true }).first().isVisible())
  await fragmentIntegrity(page)

  for (const skill of map.skills) {
    const target = 'habilidade-' + skill.name
    const leaf = hashLink(tree.locator('.tree-canvas'), target).filter({ visible: true })
    const detail = await follow(page, leaf, target)
    assert.ok(await detail.getByRole('heading', { name: skill.title, exact: true }).isVisible())
    await includesText(detail, skill.name)
    await includesText(detail, skill.purpose)
    assert.match(await detail.innerText(), /exemplo fictício/i)
    await includesText(detail, skill.example)
    await revealTools(detail, skill)
    for (const next of skill.next) {
      const nextId = 'habilidade-' + next
      await follow(page, hashLink(detail, nextId), nextId)
      await returnTo(page, target)
    }
    const related = map.journeys.filter((journey) =>
      journey.steps.some((step) => step.skill === skill.name),
    )
    if (related.length > 0) {
      const disclosure = detail.locator('summary').filter({ hasText: 'Jornadas com esta função' })
      await disclosure.click()
      for (const journey of related) {
        const journeyId = 'jornada-' + journey.id
        await follow(page, hashLink(detail, journeyId), journeyId)
        await returnTo(page, target)
      }
    }
  }
  await noHorizontalOverflow(page)
})

test('all three journeys expose their steps, conditions and alternatives offline', async (t) => {
  const map = buildFeatureMap(repository)
  const page = await openMap(t, map)
  const journeys = await switchView(page, 'Jornadas', 'jornadas')
  assert.deepEqual(
    map.journeys.map((journey) => journey.label),
    journeyLabels,
  )
  for (const journey of map.journeys) {
    const id = 'jornada-' + journey.id
    const label = journeys.getByRole('link', { name: journey.label, exact: true })
    const detail = await follow(page, label, id)
    assert.ok(await detail.getByRole('heading', { name: journey.title, exact: true }).isVisible())
    assert.match(await detail.innerText(), /exemplo fictício/i)
    await includesText(detail, journey.intro)
    await includesText(detail, journey.decision)
    for (const step of journey.steps) {
      const target = 'habilidade-' + step.skill
      const card = detail.locator('li').filter({ hasText: step.text })
      await includesText(card, step.title)
      await follow(page, hashLink(card, target), target)
      await returnTo(page, id)
    }
    const alternative = 'habilidade-' + journey.alternative
    const deviation = detail.getByRole('link', { name: /abrir etapa de desvio/i })
    assert.equal(await deviation.getAttribute('href'), '#' + alternative)
    await follow(page, deviation, alternative)
    await returnTo(page, id)
  }
  await noHorizontalOverflow(page)
})

async function checkSharedTools(section: Locator, map: FeatureMap, skill: Feature) {
  assert.ok(await section.getByRole('heading', { name: 'Ferramentas declaradas' }).isVisible())
  for (const tool of skill.tools) {
    const expected = map.skills
      .filter((peer) => peer.name !== skill.name && peer.tools.includes(tool))
      .map((peer) => '#conexao-' + peer.name)
      .sort()
    const name = section.getByText(tool, { exact: true })
    assert.ok(await name.isVisible())
    if (expected.length === 0) {
      assert.match(await name.locator('..').innerText(), /só aqui/i)
    } else {
      const summary = name.locator('..')
      const group = summary.locator('..')
      await summary.click()
      const linked = await group
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href')).sort())
      assert.deepEqual(linked, expected, `Shared ${tool} for ${skill.name}`)
      await summary.click()
    }
    if (map.externalTools.includes(tool))
      assert.match(await name.locator('..').innerText(), /externa/i)
  }
}

test('one focus at a time distinguishes tool peers, documented handoffs and suggested paths', async (t) => {
  const map = buildFeatureMap(repository)
  const page = await openMap(t, map)
  const connections = await switchView(page, 'Conexões', 'conexoes')
  const choose = connections.locator('summary').filter({ hasText: 'Escolher outra função' })
  await choose.click()
  const choices = choose.locator('..')
  assert.equal(await choices.getByRole('link').count(), map.skills.length)
  for (const skill of map.skills) {
    const id = 'conexao-' + skill.name
    const focus = await follow(page, hashLink(choices, id), id)
    assert.equal(await connections.locator('article:visible').count(), 1)
    assert.ok(await focus.getByRole('heading', { name: skill.title, exact: true }).isVisible())
    const section = (name: string) =>
      focus.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await checkSharedTools(section('Ferramentas declaradas'), map, skill)
    const evidence = section('Troca de evidência')
    const exchanges = map.exchanges.filter(
      ({ from, to }) => from === skill.name || to === skill.name,
    )
    assert.equal(await evidence.getByRole('link').count(), exchanges.length)
    for (const exchange of exchanges) {
      const incoming = exchange.to === skill.name
      const peer = incoming ? exchange.from : exchange.to
      const link = hashLink(evidence, 'conexao-' + peer)
      assert.match(await link.innerText(), incoming ? /recebe de/i : /entrega a/i)
      await includesText(evidence, exchange.evidence)
      await includesText(evidence, exchange.source)
    }
    const paths = section('Caminhos sugeridos')
    for (const next of skill.next) assert.ok(await hashLink(paths, 'conexao-' + next).isVisible())
    const routes = map.handoffs.filter((handoff) => handoff.from === skill.name)
    const examples = paths.locator('summary').filter({ hasText: 'Pedido fictício' })
    assert.equal(await examples.count(), routes.length)
    for (const route of routes) {
      const entry = paths.locator('.route').filter({ has: hashLink(page, 'conexao-' + route.to) })
      const request = entry.getByText(route.example, { exact: true })
      const disclosure = entry.locator('details').filter({
        has: page.getByText(route.example, { exact: true }),
      })
      await disclosure.locator('summary').click()
      assert.ok(await request.isVisible())
    }
    const target = 'habilidade-' + skill.name
    await follow(page, hashLink(focus, target), target)
    await returnTo(page, id)
  }

  const investigate = panel(page, 'conexao-qa-investigar')
  await follow(page, hashLink(choices, 'conexao-qa-investigar'), 'conexao-qa-investigar')
  const reviewing = investigate.getByRole('link', { name: /entrega a qa-revisar/i })
  const review = await follow(page, reviewing, 'conexao-qa-revisar')
  await follow(
    page,
    review.getByRole('link', { name: /recebe de qa-investigar/i }),
    'conexao-qa-investigar',
  )
  const origin = present(map.skills.find((skill) => skill.name === 'qa-investigar'))
  const peer = present(
    map.skills.find(
      (skill) => skill !== origin && skill.tools.some((tool) => origin.tools.includes(tool)),
    ),
  )
  const shared = present(peer.tools.find((tool) => origin.tools.includes(tool)))
  const disclosure = investigate.locator('details.tool-peers').filter({
    has: page.getByText(shared, { exact: true }),
  })
  await disclosure.locator('summary').click()
  const peerId = 'conexao-' + peer.name
  await follow(page, hashLink(disclosure, peerId), peerId)
  await returnTo(page, 'conexao-qa-investigar')

  const suggested = investigate.locator('section').filter({
    has: page.getByRole('heading', { name: 'Caminhos sugeridos', exact: true }),
  })
  const suggestedId = 'conexao-' + present(origin.next[0])
  await follow(page, hashLink(suggested, suggestedId), suggestedId)
  await returnTo(page, 'conexao-qa-investigar')
  await noHorizontalOverflow(page)
})

test('confirmed and inconclusive decisions expose different outputs and keep a route back', async (t) => {
  const page = await openMap(t, buildFeatureMap(repository), widths.mobile)
  const decisions = await switchView(page, 'Como o agente pensa', 'como-o-agente-pensa')
  for (const [label, id, target, action, result] of [
    [
      'Confirmado',
      'decisao-confirmado',
      'habilidade-qa-reportar',
      'Preparar o chamado',
      /parecer confirmou a divergência/i,
    ],
    [
      'Inconclusivo',
      'decisao-inconclusivo',
      'habilidade-qa-investigar',
      'Voltar à investigação',
      /sem abrir chamado/i,
    ],
  ] as const) {
    const detail = await follow(page, decisions.getByRole('link', { name: label, exact: true }), id)
    assert.equal(await decisions.locator('article:visible').count(), 1)
    assert.match(await detail.innerText(), /exemplo fictício/i)
    for (const stage of ['Entrada', 'Regra', 'Evidência', 'Decisão', 'Saída']) {
      assert.ok(await detail.getByRole('heading', { name: stage, exact: true }).isVisible())
    }
    assert.match(await detail.innerText(), result)
    const criteria = detail.locator('summary').filter({ hasText: /quando parar ou pedir revisão/i })
    await criteria.click()
    assert.match(await criteria.locator('..').innerText(), /refutar .+ encerre o achado/i)
    const next = detail.getByRole('link', { name: action, exact: true })
    assert.equal(await next.getAttribute('href'), '#' + target)
    await follow(page, next, target)
    await returnTo(page, id)
    await noHorizontalOverflow(page)
  }
})

async function tabTo(page: Page, item: Locator) {
  assert.ok(await item.isVisible())
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await page.keyboard.press('Tab')
    if (await item.evaluate((element) => element === document.activeElement)) return
  }
  assert.fail(`Tab never reached ${await item.innerText()}`)
}

async function assertKeyboardFocus(item: Locator) {
  const focus = await item.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      active: document.activeElement === element,
      outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
      shadow: style.boxShadow !== 'none',
    }
  })
  assert.ok(focus.active && (focus.outline || focus.shadow), 'Keyboard focus must be visible')
}

function composite(front: number[], backing: number[]) {
  const alpha = (front[3] ?? 0) / 255
  return backing.map((value, channel) => alpha * (front[channel] ?? 0) + (1 - alpha) * value)
}

function luminance(rgb: number[]) {
  const weights = [0.2126, 0.7152, 0.0722]
  return rgb.reduce((total, value, channel) => {
    const s = value / 255
    const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    return total + linear * (weights[channel] ?? 0)
  }, 0)
}

async function assertTextContrast(items: Locator) {
  const measured = await items.evaluateAll((nodes) => {
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('Canvas is unavailable for the contrast calculation')
    return nodes.map((node) => {
      const layers: string[] = []
      for (let layer: Element | null = node; layer; layer = layer.parentElement) {
        layers.unshift(getComputedStyle(layer).backgroundColor)
      }
      const samples = [...layers, getComputedStyle(node).color].map((color) => {
        context.clearRect(0, 0, 1, 1)
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        return [...context.getImageData(0, 0, 1, 1).data]
      })
      return { text: node.textContent?.trim(), samples }
    })
  })
  assert.ok(measured.length > 0)
  for (const { text, samples } of measured) {
    const background = samples
      .slice(0, -1)
      .reduce((rgb, layer) => composite(layer, rgb), [255, 255, 255])
    const foreground = composite(present(samples.at(-1)), background)
    const tones = [luminance(foreground), luminance(background)]
    const ratio = (Math.max(...tones) + 0.05) / (Math.min(...tones) + 0.05)
    assert.ok(ratio >= 4.5, `“${text}” has ${ratio.toFixed(2)}:1 on its solid background`)
  }
}

for (const width of [widths.small, widths.mobile]) {
  test(`the ${width}px offline layout supports keyboard entry and return, plus all four views`, async (t) => {
    const map = buildFeatureMap(repository)
    const page = await openMap(t, map, width)
    const tree = panel(page, 'arvore')
    await noHorizontalOverflow(page)
    const area = tree.locator('summary').filter({ hasText: 'Investigar' })
    const group = area.locator('..')
    const skill = present(map.skills.find((item) => item.name === 'qa-investigar'))
    const id = 'habilidade-' + skill.name
    const leaf = hashLink(group, id)
    assert.equal(await group.getAttribute('open'), null)
    assert.equal(await leaf.isVisible(), false)
    await tabTo(page, area)
    await assertKeyboardFocus(area)
    await page.keyboard.press('Enter')
    await tabTo(page, leaf)
    await assertKeyboardFocus(leaf)
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.hash === '#' + id)
    const detail = panel(page, id)
    assert.ok(await detail.evaluate((node) => node === document.activeElement))
    assert.ok(await detail.isVisible())
    assert.equal(await leaf.isVisible(), false)
    await noHorizontalOverflow(page)

    const returnLink = detail.getByRole('link', { name: /voltar à árvore/i })
    await tabTo(page, returnLink)
    await assertKeyboardFocus(returnLink)
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.hash === '#arvore')
    assert.ok(await tree.isVisible())
    assert.ok(await tree.evaluate((node) => node === document.activeElement))
    assert.ok(await leaf.isVisible(), 'The category the reader expanded should stay open')
    for (const [label, fragment] of [
      ['Jornadas', 'jornadas'],
      ['Conexões', 'conexoes'],
      ['Como o agente pensa', 'como-o-agente-pensa'],
      ['Árvore', 'arvore'],
    ]) {
      assert.ok(label && fragment)
      await switchView(page, label, fragment)
      await noHorizontalOverflow(page)
    }
  })
}

test('dashboard navigation and representative content meet 4.5:1 on their solid backgrounds', async (t) => {
  const page = await openMap(t, buildFeatureMap(repository))
  const nav = page.getByRole('navigation', { name: 'Áreas do mapa' })
  assert.equal(await nav.getByRole('link').count(), 4)
  await assertTextContrast(nav.getByRole('link'))
  await assertTextContrast(page.getByRole('heading', { level: 1 }))
  const tree = await switchView(page, 'Árvore', 'arvore')
  const target = 'habilidade-qa-inteligencia'
  const detail = await follow(page, hashLink(tree, target).filter({ visible: true }), target)
  await assertTextContrast(detail.locator('h2:visible, p:visible, a:visible, summary:visible'))
  for (const [label, id] of [
    ['Jornadas', 'jornadas'],
    ['Conexões', 'conexoes'],
    ['Como o agente pensa', 'como-o-agente-pensa'],
  ] as const) {
    const active = await switchView(page, label, id)
    await assertTextContrast(
      active.locator('h2:visible, h3:visible, p:visible, a:visible, summary:visible'),
    )
  }
})

test('an expanded catalog keeps long task, skill and tool names readable without widening mobile', async (t) => {
  const map = buildFeatureMap(repository)
  const template = present(map.skills[0])
  const tool = 'ferramenta' + 'extraordinariamentecomprida'.repeat(5)
  const added = Array.from({ length: 32 }, (_, index): Feature => ({
    ...template,
    name: `qa-funcionalidade-${index}-${'extraordinariamentecomprida'.repeat(4)}`,
    title:
      index === 1 ? 'W'.repeat(24) : `Função ${index} ${'ExtraordinariamenteComprida'.repeat(5)}`,
    area: 'Outras tarefas',
    color: '#bdd2ff',
    tools: index === 0 ? [] : [tool],
    next: [],
  }))
  present(added[2]).title = 'Documentação '.repeat(12).trim()
  const page = await openMap(
    t,
    { ...map, skills: [...map.skills, ...added], tools: [...map.tools, tool] },
    widths.small,
  )
  await fragmentIntegrity(page)
  const skill = present(added.at(-1))
  const id = 'habilidade-' + skill.name
  const tree = panel(page, 'arvore')
  const area = tree.locator('details').filter({ has: hashLink(page, id) })
  const leaf = hashLink(area, id)
  if (!(await leaf.isVisible())) await area.locator('summary').click()
  await noHorizontalOverflow(page)
  const detail = await follow(page, leaf, id)
  assert.ok(await detail.getByRole('heading', { name: skill.title, exact: true }).isVisible())
  await includesText(detail, skill.name)
  await revealTools(detail, skill)
  await noHorizontalOverflow(page)
  await follow(page, detail.getByRole('link', { name: /voltar à árvore/i }), 'arvore')
  const noToolsSkill = present(added[0])
  const noToolsId = 'habilidade-' + noToolsSkill.name
  const noToolsDetail = await follow(page, hashLink(area, noToolsId), noToolsId)
  await revealTools(noToolsDetail, noToolsSkill)
  const noToolsFocusId = 'conexao-' + noToolsSkill.name
  const noToolsFocus = await follow(page, hashLink(noToolsDetail, noToolsFocusId), noToolsFocusId)
  assert.match(await noToolsFocus.innerText(), /sem ferramentas vinculadas/i)
  assert.match(await noToolsFocus.innerText(), /nenhuma troca documentada/i)
  assert.match(await noToolsFocus.innerText(), /sem sugestão para esta função/i)
  await noHorizontalOverflow(page)

  await page.setViewportSize({ width: widths.desktop, height: 990 })
  await switchView(page, 'Árvore', 'arvore')
  const desktopLink = hashLink(tree, id).filter({ visible: true })
  const fits = await desktopLink.evaluate(
    (element) =>
      element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight,
  )
  assert.ok(fits, 'A long function label must fit its desktop tree card')
  await follow(page, desktopLink, id)
  await noHorizontalOverflow(page)

  await page.setViewportSize({ width: 1050, height: 840 })
  for (const wideSkill of added.slice(1, 3)) {
    const wideLink = hashLink(tree.locator('.desktop-tree'), 'habilidade-' + wideSkill.name)
    const bounds = present(await wideLink.boundingBox())
    const text = present(await wideLink.getByText(wideSkill.title, { exact: true }).boundingBox())
    assert.ok(
      text.y >= bounds.y && text.y + text.height <= bounds.y + bounds.height,
      wideSkill.title,
    )
  }
  await noHorizontalOverflow(page)
})

test('empty data keeps all views accessible without offering dead destinations', async (t) => {
  const map: FeatureMap = {
    skills: [],
    tools: [],
    externalTools: [],
    handoffs: [],
    journeys: [],
    exchanges: [],
    fingerprint: 'empty',
  }
  const page = await openMap(t, map, widths.small)
  await fragmentIntegrity(page)
  for (const [label, id, state] of [
    ['Árvore', 'arvore', /(?:sem|nenhuma) funç/i],
    ['Jornadas', 'jornadas', /(?:sem|nenhuma) jornada/i],
    ['Conexões', 'conexoes', /sem funções para conectar/i],
    ['Como o agente pensa', 'como-o-agente-pensa', /critérios de revisão indisponíveis/i],
  ] as const) {
    const active = await switchView(page, label, id)
    assert.match(await active.innerText(), state)
    await noHorizontalOverflow(page)
  }
})
