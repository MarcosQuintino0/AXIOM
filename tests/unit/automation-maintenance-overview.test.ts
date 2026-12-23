import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import type { ApiMap } from '../../src/modules/automation/maintenance/map/model.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  mismatch,
  OPERATION,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'
import {
  cells,
  requirementsOf,
  type State,
  variant,
  withOperations,
} from '../support/maintenance-overview.js'

const SECTIONS = [
  'agora',
  'lacunas',
  'operacoes',
  'matriz',
  'regras',
  'sem-operacao',
  'fila',
  'comparacao',
  'historico',
  'eficacia',
  'rodadas',
  'achados',
  'limites',
]

async function mapOf(t: TestContext) {
  const space = workspace(t)
  const context = await loadMaintenance(space.root, space.request())
  return buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
    comparisons: { comparisons: 1, withoutRequirement: 0, reduced: null, coverage: 'complete' },
  })
}

function between(html: string, start: RegExp, end: RegExp) {
  const from = html.search(start)
  assert.ok(from >= 0, 'missing ' + start.source)
  const rest = html.slice(from + 1)
  const to = rest.search(end)
  return html.slice(from, to < 0 ? html.length : from + 1 + to)
}

test('previews one resolved family only in its operation and module without granting credit', async (t) => {
  const base = await mapOf(t)
  const map = withOperations(base, [
    cells(variant(base, 'save', 'POST /items'), { gap: 2, failed: 1 }),
    cells(variant(base, 'read', 'GET /items'), { gap: 1 }),
    cells(variant(base, 'other', 'GET /orders'), { gap: 1 }),
    cells(variant(base, 'done', 'DELETE /items'), { proven: 1 }),
  ])
  const snapshot = structuredClone(map)
  const previews = [
    ...renderApiMap(map).matchAll(/<details class="gap-preview">[\s\S]*?<\/details>/gu),
  ].map(([html]) => textOf(html))
  assert.equal(previews.length, 3)
  assert.match(previews[0] ?? '', /Nesta operação 2 → 1 Neste módulo 3 → 2/u)
  assert.match(previews[1] ?? '', /Nesta operação 1 → 0 Neste módulo 3 → 2/u)
  assert.match(previews[2] ?? '', /Nesta operação 1 → 0 Neste módulo 1 → 0/u)
  assert.ok(previews.every((text) => text.includes('não altera a cobertura')))
  assert.deepEqual(map, snapshot)
})

const sectionOf = (html: string, id: string) =>
  between(html, new RegExp(`<section[^>]*\\sid="${id}"`, 'u'), /<section[\s>]|<\/main>/u)

function panel(html: string, name: string) {
  const found = new RegExp(`<article class="panel ${name}">[\\s\\S]*?</article>`, 'u').exec(html)
  assert.ok(found, 'panel ' + name)
  return found[0]
}

const textOf = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/gu, ' ')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()

const itemsOf = (html: string) => html.match(/<li[\s>][\s\S]*?<\/li>/gu) ?? []

const reviewsOf = (html: string) =>
  html.match(/<article class="review">[\s\S]*?<\/article>/gu) ?? []

const moduleRows = (html: string) =>
  [...html.matchAll(/<a class="module" href="#([^"]*)"[^>]*>[\s\S]*?<\/a>/gu)].map((found) => ({
    target: found[1] ?? '',
    html: found[0],
    text: textOf(found[0]),
  }))

function outsideDetails(html: string) {
  let depth = 0
  let kept = ''
  for (const part of html.split(/(<details\b|<\/details>)/u)) {
    if (part === '<details') depth += 1
    else if (part === '</details>') depth -= 1
    else if (!depth) kept += part
  }
  return kept
}

function assertSelfContained(html: string) {
  assert.doesNotMatch(html, /<(?:script|img|iframe)\b|https?:|url\(/iu)
  const ids = [...html.matchAll(/\sid="([^"]*)"/gu)].map((found) => found[1])
  assert.deepEqual(
    ids.filter((id, position) => ids.indexOf(id) !== position),
    [],
  )
  const links = [...html.matchAll(/\shref="#([^"]*)"/gu)].map((found) => found[1])
  assert.ok(links.length)
  assert.deepEqual(
    links.filter((link) => !ids.includes(link)),
    [],
  )
}

function assertLegend(html: string, totals: [RegExp, number][]) {
  const legend = /<ul class="legend chart"[^>]*>([\s\S]*?)<\/ul>/u.exec(html)?.[1]
  assert.ok(legend, 'chart legend')
  for (const [word, total] of totals) {
    const line = itemsOf(legend)
      .map(textOf)
      .find((text) => word.test(text))
    assert.match(line ?? '', new RegExp(`\\b${total}\\b`, 'u'), 'legend ' + word.source)
  }
}

test('offers the top bar, the theme choice, the title and every original section', async (t) => {
  const map = await mapOf(t)
  map.project = 'loja-api'
  const html = renderApiMap(map)
  const bar = between(html, /<header class="topbar"/u, /<\/header>/u)
  const nav = /<nav aria-label="Principal">([\s\S]*?)<\/nav>/u.exec(bar)?.[1] ?? ''
  for (const id of ['visao-geral', 'matriz', 'revisoes', 'secoes'])
    assert.ok(nav.includes(`href="#${id}"`), 'main navigation ' + id)
  const inputs: string[] = html.match(/<input\b[^>]*name="tema"[^>]*>/gu) ?? []
  assert.equal(inputs.length, 3)
  for (const id of ['tema-sistema', 'tema-claro', 'tema-escuro']) {
    const input: string = inputs.find((tag) => tag.includes(`id="${id}"`)) ?? ''
    assert.match(input, /type="radio"/u, id)
    assert.equal(/\schecked[\s=/>]/u.test(input), id === 'tema-sistema', id)
  }
  const title = textOf(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '')
  assert.match(title, /Cobertura de APIs/u)
  assert.match(title, /loja-api/u)
  const explore = /<a\b[^>]*href="#matriz"[^>]*>(?:(?!<\/a>)[\s\S])*?Explorar mapa/u
  assert.match(html, explore)
  const index = /<nav id="secoes" aria-label="Seções"[^>]*>([\s\S]*?)<\/nav>/u.exec(html)?.[1]
  assert.ok(index, 'section index')
  for (const id of SECTIONS) {
    assert.ok(index.includes(`href="#${id}"`), 'index link ' + id)
    assert.match(html, new RegExp(`<section[^>]*\\sid="${id}"`, 'u'), 'section ' + id)
  }
  assertSelfContained(html)
})

test('orders the overview panels and never shows a percentage in it', async (t) => {
  const html = sectionOf(renderApiMap(await mapOf(t)), 'visao-geral')
  const marks = [
    '<article class="panel highlight">',
    '<article class="panel run">',
    '<article class="panel modules">',
    '<article class="panel featured">',
    '<ul class="counts" aria-label="Contagens">',
  ]
  const positions = marks.map((mark) => html.indexOf(mark))
  assert.ok(!positions.includes(-1), 'all panels present')
  assert.deepEqual(
    positions,
    [...positions].sort((left, right) => left - right),
  )
  const titles = [
    ['highlight', 'Requisitos comprovados'],
    ['run', 'Execução avaliada'],
    ['modules', 'Tipos de teste por módulo'],
    ['featured', 'Revisões em destaque'],
  ] as const
  for (const [name, title] of titles)
    assert.match(panel(html, name), new RegExp(`<h2[^>]*>[\\s\\S]*?${title}[\\s\\S]*?</h2>`, 'u'))
  assert.ok(!html.includes('%'), 'no percent sign')
})

test('celebrates only when every declared requirement is proven', async (t) => {
  const base = await mapOf(t)
  const render = (states: State[], critical: boolean[] = []) => {
    const node = variant(base, 'op-a', OPERATION, states)
    requirementsOf(node).forEach((item, position) => {
      if (critical[position]) item.requirement.critical = true
    })
    return panel(renderApiMap(withOperations(base, [node])), 'highlight')
  }
  const all = render(['proven', 'proven'])
  assert.match(all, /<p class="score"><b>2<\/b> <span>\/ 2<\/span><\/p>/u)
  assert.match(all, /class="note good"/u)
  const open = render(['proven', 'missing'])
  assert.match(open, /<p class="score"><b>1<\/b> <span>\/ 2<\/span><\/p>/u)
  assert.doesNotMatch(open, /note good/u)
  const critical = render(['proven', 'failed'], [true, true])
  assert.doesNotMatch(critical, /note good/u)
  assert.match(textOf(critical), /1 de 2 requisitos críticos comprovados/u)
  const none = render([])
  assert.match(textOf(none), /Nenhum requisito declarado/u)
  assert.doesNotMatch(none, /note good/u)
})

test('reports the evaluated run without inventing trials or durations', async (t) => {
  const base = await mapOf(t)
  const absent = structuredClone(base)
  absent.delivery.evidence = null
  absent.delivery.runs = []
  absent.efficacy.trials = []
  const silent = textOf(panel(renderApiMap(absent), 'run'))
  assert.match(silent, /Nenhuma execução atual informada/u)
  assert.match(silent, /Nenhum ensaio informado/u)
  assert.doesNotMatch(silent, /\b0\s*(?:\/|de)\s*0\b/u)
  const tried = structuredClone(base)
  tried.efficacy.trials = (['demonstrated', 'demonstrated', 'pending'] as const).map(
    (state, position) => ({
      requirement: 'RES-01-' + position,
      rule: 'RES-01',
      state,
      reason: state === 'pending' ? 'control-not-informed' : 'observed',
      evidence: { correct: 'atual', defective: 'outra', control: null },
      falsePositiveControl: 'pending',
    }),
  )
  const informed = textOf(panel(renderApiMap(tried), 'run'))
  assert.match(informed, /\b2\s*\/\s*3\b/u)
  assert.doesNotMatch(informed, /Nenhum ensaio informado/u)
  for (const text of [silent, informed])
    assert.doesNotMatch(
      text,
      /duração|\b\d+(?:[.,]\d+)?\s*(?:ms|s|seg|segundos?|min|minutos?|h|horas?)\b/iu,
    )
})

test('groups modules by route and links each row to where it can be read', async (t) => {
  const base = await mapOf(t)
  const nodes = [
    variant(base, 'op-listar', 'GET /api/v1/vagas'),
    variant(base, 'op-criar', 'POST /api/v1/vagas/{id}'),
    variant(base, 'op-cancelar', OPERATION),
    variant(base, 'op-livre', 'rotina noturna'),
    variant(base, 'op-solta', null),
  ].map((node) => cells(node, { proven: 5 }))
  const html = renderApiMap(withOperations(base, nodes))
  const rows = moduleRows(panel(html, 'modules'))
  assert.equal(rows.length, 4)
  const row = (name: string) => {
    const found = rows.find(({ text }) => text.includes(name))
    assert.ok(found, 'module ' + name)
    return found
  }
  assert.equal(row('reservas').target, 'op-cancelar')
  assert.equal(row('Nome livre').target, 'op-livre')
  assert.equal(row('Sem caminho declarado').target, 'op-solta')
  const shared = row('vagas').target
  assert.ok(!nodes.some(({ anchor }) => anchor === shared), 'module heading, not one operation')
  assert.ok(sectionOf(html, 'operacoes').includes(`id="${shared}"`), 'heading in operations')
  for (const entry of rows)
    assert.equal(entry.html.split('<span class="seg proven"').length - 1, 1, entry.text)
  assertSelfContained(html)
})

test('totals every cell state in words with one bar segment per state', async (t) => {
  const base = await mapOf(t)
  const node = cells(variant(base, 'op-a', OPERATION), {
    proven: 17,
    failed: 16,
    doubtful: 15,
    gap: 14,
    declared: 13,
    'not-applicable': 12,
    recommended: 11,
    'not-assessed': 18,
  })
  const modules = panel(renderApiMap(withOperations(base, [node])), 'modules')
  assertLegend(modules, [
    [/provad/iu, 17],
    [/falha/iu, 16],
    [/dúvida/iu, 15],
    [/lacuna/iu, 14],
    [/declarad/iu, 13],
    [/aplica/iu, 12],
    [/recomendad/iu, 11],
    [/avaliad/iu, 18],
  ])
  const row = moduleRows(modules)[0]
  assert.ok(row)
  const segments = [...row.html.matchAll(/<span class="seg ([a-z-]+)"/gu)].map((found) => found[1])
  assert.equal(segments.length, 8)
  assert.equal(new Set(segments).size, 8)
})

test('keeps many modules bounded without losing any total', async (t) => {
  const base = await mapOf(t)
  const nodes = Array.from({ length: 20 }, (_, position) =>
    cells(variant(base, 'op-' + position, `GET /modulo${position}`), { proven: 2, gap: 1 }),
  )
  const modules = panel(renderApiMap(withOperations(base, nodes)), 'modules')
  assert.equal(moduleRows(modules).length, 20)
  const visible = moduleRows(outsideDetails(modules))
  assert.ok(visible.length > 0 && visible.length <= 6, `${visible.length} visible rows`)
  assert.match(modules, /<details class="more-modules">/u)
  assertLegend(modules, [
    [/provad/iu, 40],
    [/lacuna/iu, 20],
  ])
})

test('features blockers, failures and doubts before other gaps, once per operation', async (t) => {
  const base = await mapOf(t)
  const gapOnly = cells(variant(base, 'op-lacuna', 'GET /lacuna'), { gap: 3 })
  const doubtful = variant(base, 'op-duvida', 'GET /duvida', ['doubtful', 'missing'])
  const failing = cells(variant(base, 'op-falha', 'GET /falha', ['failed', 'doubtful']), { gap: 1 })
  gapOnly.classification.declared = 'high'
  failing.classification.declared = 'low'
  const map = withOperations(base, [gapOnly, doubtful, failing])
  const targets = (value: ApiMap) =>
    itemsOf(panel(renderApiMap(value), 'featured')).map(
      (item) => /href="#([^"]*)"/u.exec(item)?.[1],
    )
  assert.deepEqual(targets(map), ['op-falha', 'op-duvida', 'op-lacuna'])
  map.findings = [{ severity: 'blocker', code: 'lost-proof', message: 'bloqueio-sintetico' }]
  map.status = 'blocked'
  assert.deepEqual(targets(map), ['achados', 'op-falha', 'op-duvida'])
})

test('leaves the featured panel honestly empty when nothing is pending', async (t) => {
  const base = await mapOf(t)
  const map = withOperations(base, [variant(base, 'op-a', OPERATION)])
  assert.deepEqual(map.gaps, [])
  const featured = panel(renderApiMap(map), 'featured')
  assert.match(featured, /class="empty"/u)
  assert.equal(itemsOf(featured).length, 0)
})

test('says when no official coverage was informed', async (t) => {
  const base = await mapOf(t)
  const official = (map: ApiMap) => {
    const html = renderApiMap(map)
    const counts = /<ul class="counts" aria-label="Contagens">([\s\S]*?)<\/ul>/u.exec(html)?.[1]
    const line = itemsOf(counts ?? '')
      .map(textOf)
      .find((text) => text.includes('Cobertura oficial'))
    assert.ok(line, 'official coverage count')
    return line
  }
  const node = variant(base, 'op-a', OPERATION)
  assert.match(official(withOperations(base, [node])), /não informada/iu)
  const row = { criterion: 'RES-01', revision: '3', covered: true }
  node.official = [{ ...row, authority: 'approved', execution: 'passed' }]
  assert.doesNotMatch(official(withOperations(base, [node])), /não informada/iu)
})

test('names every matrix cell and totals the gaps of each row', async (t) => {
  const base = await mapOf(t)
  const node = cells(variant(base, 'op-a', OPERATION), { proven: 1, failed: 1, gap: 2 })
  const matrix = sectionOf(renderApiMap(withOperations(base, [node])), 'matriz')
  const region = /<[a-z]+\b[^>]*aria-label="Matriz de famílias por operação"[^>]*>/u.exec(matrix)
  assert.match(region?.[0] ?? '', /role="region"/u)
  assert.match(region?.[0] ?? '', /tabindex="0"/u)
  const expected = [
    ['proven', 'familia-0', 'provada'],
    ['failed', 'familia-1', 'com falha'],
    ['gap', 'familia-2', 'lacuna'],
  ] as const
  const links = matrix.match(/<a\b[^>]*class="cell [^>]*>/gu) ?? []
  for (const [status, family, words] of expected) {
    const name = `aria-label="${OPERATION}, Tipo ${family}: ${words}`
    const found = links.find((tag) => tag.includes(name))
    assert.ok(found?.includes(`class="cell ${status}"`), name)
  }
  const headers = [...matrix.matchAll(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/gu)]
  assert.equal(textOf(headers.at(-1)?.[1] ?? ''), 'Lacunas')
  const lines = matrix.match(/<tr[\s>][\s\S]*?<\/tr>/gu) ?? []
  const row = lines.find((line) => line.includes('href="#op-a"'))
  const last = [...(row ?? '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gu)].at(-1)?.[1]
  assert.match(textOf(last ?? ''), /\b2\b/u)
})

test('reviews each unproven requirement without expected or observed values', async (t) => {
  const expected = 'sentinela-esperada-7f31'
  const observed = 'sentinela-observada-9c42'
  const items = [requirement({ expected, step: 'readback', entity: 'reserva', field: 'status' })]
  const reading = { ...mismatch(observed), expected }
  const map = await mapOf(t)
  const space = workspace(t)
  space.save('suite/docs/requisitos.json', requirements(items))
  const run = space.saveRun('falha', capture([{ readings: [reading] }]))
  const context = await loadMaintenance(
    space.root,
    space.request({ evidence: [run], current: 'falha' }),
  )
  const failed = buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  })
  assert.equal(failed.summary.proofs.failed, 1)
  const html = renderApiMap(failed)
  assert.ok(!html.includes(expected) && !html.includes(observed), 'values never appear')
  const reviews = reviewsOf(sectionOf(html, 'revisoes'))
  assert.equal(reviews.length, 1)
  const review = reviews[0] ?? ''
  const terms = [...review.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>/gu)].map((found) =>
    textOf(found[1] ?? ''),
  )
  for (const term of ['Fonte', 'Regra', 'Evidência', 'Ação recomendada'])
    assert.ok(terms.includes(term), 'term ' + term)
  for (const word of [/releitura/iu, /reserva/u, /status/u]) assert.match(textOf(review), word)
  // The proven fixture has nothing to review.
  assert.equal(map.summary.requirements, 1)
  const proven = withOperations(map, [variant(map, 'op-a', OPERATION)])
  assert.equal(reviewsOf(sectionOf(renderApiMap(proven), 'revisoes')).length, 0)
})

test('lists failures first and folds the reviews after the tenth', async (t) => {
  const base = await mapOf(t)
  const states: State[] = [
    ...Array.from({ length: 6 }, (): State => 'missing'),
    ...Array.from({ length: 4 }, (): State => 'doubtful'),
    ...Array.from({ length: 4 }, (): State => 'failed'),
    'proven',
  ]
  const node = variant(base, 'op-a', OPERATION, states)
  for (const item of requirementsOf(node))
    item.requirement.field = 'campo-' + item.proof.state + '-' + item.requirement.id
  const section = sectionOf(renderApiMap(withOperations(base, [node])), 'revisoes')
  const reviews = reviewsOf(section)
  assert.equal(reviews.length, 14)
  const failed = reviews.map((review) => review.includes('campo-failed-'))
  assert.deepEqual(
    failed,
    reviews.map((_, position) => position < 4),
  )
  assert.ok(!reviews.join('').includes('campo-proven-'), 'proven is not reviewed')
  const visible = reviewsOf(outsideDetails(section)).length
  assert.ok(visible > 0 && visible <= 10, `${visible} visible reviews`)
})

test('does not celebrate a review list without any declared requirement', async (t) => {
  const base = await mapOf(t)
  const map = withOperations(base, [variant(base, 'op-a', OPERATION, [])])
  const section = sectionOf(renderApiMap(map), 'revisoes')
  assert.equal(reviewsOf(section).length, 0)
  assert.match(textOf(section), /nenhum requisito[^.]*declarad|nada foi declarado/iu)
  assert.doesNotMatch(section, /note good|parabéns|tudo (?:certo|comprovado)/iu)
})

test('escapes hostile project and route text and stays self-contained', async (t) => {
  const base = await mapOf(t)
  const node = variant(base, 'op-a', 'GET /"><img src=x onerror=alert(1)>', ['failed'])
  const map = withOperations(base, [cells(node, { gap: 1 })])
  map.project = 'loja"><script>alert(1)'
  const html = renderApiMap(map)
  assert.ok(html.includes('&lt;img'), 'route is shown escaped')
  assert.ok(html.includes('&lt;script'), 'project is shown escaped')
  assertSelfContained(html)
})
test('keeps a repeated attempt inconclusive in both orders and counts a shared case once', async (t) => {
  const base = await mapOf(t)
  const node = variant(base, 'op-a', OPERATION)
  const entry = node.rules[0]?.cases[0]
  const execution = entry?.executions[0]
  assert.ok(entry && execution)
  const result = () => {
    const other = structuredClone(node)
    other.anchor = 'op-b'
    const map = withOperations(base, [node, other])
    return textOf(panel(renderApiMap(map), 'run'))
  }
  entry.executions = [{ ...execution, terminal: 'passed' }]
  assert.match(result(), /passou · 1/u)
  entry.executions.push({ ...execution, terminal: 'failed' })
  for (const order of ['last', 'first']) {
    if (order === 'first') entry.executions.reverse()
    assert.match(result(), /inconclusiva \(registro duplicado\) · 1/u)
    assert.doesNotMatch(result(), /passou|falhou/u)
  }
  entry.executions[1]!.attempt = { ...execution.attempt, retry: execution.attempt.retry + 1 }
  assert.match(result(), /falhou · 1 · passou · 1/u)
})

test('distinguishes the comparison target from the optional entity alias in a review', async (t) => {
  const base = await mapOf(t)
  const operation = variant(base, 'op-a', OPERATION, ['doubtful'])
  const item = requirementsOf(operation)[0]
  assert.ok(item)
  const review = () =>
    textOf(sectionOf(renderApiMap(withOperations(base, [operation])), 'revisoes'))
  item.requirement.target = 'item.representation.saved'
  item.requirement.entity = null
  assert.match(review(), /alvo item\.representation\.saved · campo/u)
  item.requirement.entity = 'item'
  assert.match(review(), /alvo item\.representation\.saved · entidade item · campo/u)
})
