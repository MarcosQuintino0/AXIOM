import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { analyze } from '../../src/modules/axiom/analysis.js'
import { automationKind } from '../../src/modules/axiom/automation.js'
import * as ui from '../../src/modules/axiom/design/components.js'
import {
  dark,
  light,
  paletteChanges,
  radii,
  shapePairs,
  spacing,
  textPairs,
  typeScale,
  weights,
} from '../../src/modules/axiom/design/tokens.js'
import { checks } from '../../src/modules/axiom/evidence.js'
import { plural, when } from '../../src/modules/axiom/format.js'
import type { Observation } from '../../src/modules/axiom/probes.js'

const root = new URL('../../', import.meta.url)
const document = readFileSync(new URL('docs/design-system.md', root), 'utf8')
const rows = (pattern: RegExp) => [...document.matchAll(pattern)].map((found) => found.slice(1))

test('documented colours and tokens are the same set in both themes', () => {
  const colors = rows(/^\| `([a-z-]+)` \| (#[0-9A-F]{6}) \| (#[0-9A-F]{6}) \|/gm)
  assert.deepEqual(colors.map(([name]) => name).toSorted(), Object.keys(dark).toSorted())
  assert.deepEqual(Object.keys(light).toSorted(), Object.keys(dark).toSorted())
  for (const [name = '', inDark, inLight] of colors) {
    assert.equal(inDark, Reflect.get(dark, name), name)
    assert.equal(inLight, Reflect.get(light, name), name)
  }
})

test('documented type scale, spacing and radii match the tokens', () => {
  const steps = rows(/^\| `([a-z]+)` \| (\d+) \| (\d+) \| (\d+) \|/gm)
  assert.deepEqual(
    Object.fromEntries(steps.map(([name, size, line]) => [name, [Number(size), Number(line)]])),
    typeScale,
  )
  for (const step of steps)
    assert.ok(
      Object.values(weights)
        .map(String)
        .includes(step[3] ?? ''),
    )
  const spaces = rows(/^\| (\d+) \| [^|]+ \|$/gm).map(([value]) => Number(value))
  assert.deepEqual(spaces, [...spacing])
  const corners = rows(/^\| `([a-z]+)` \| (\d+) px \|/gm)
  assert.deepEqual(Object.fromEntries(corners.map(([name, value]) => [name, Number(value)])), radii)
})

function luminance(color: string) {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrast(first: string, second: string) {
  const [low = 0, high = 0] = [luminance(first), luminance(second)].toSorted((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

const themes: [string, Record<keyof typeof dark, string>][] = [
  ['azul dark', dark],
  ['azul light', light],
  ...Object.entries(paletteChanges).flatMap(
    ([name, change]): [string, Record<keyof typeof dark, string>][] => [
      [name + ' dark', { ...dark, ...change.dark }],
      [name + ' light', { ...light, ...change.light }],
    ],
  ),
]

test('allowed colour pairs keep their minimum contrast in every palette and mode', () => {
  assert.equal(themes.length, 8)
  for (const [name, theme] of themes) {
    for (const [pairs, minimum] of [
      [textPairs, 4.5],
      [shapePairs, 3],
    ] as const)
      for (const [front, back] of pairs)
        assert.ok(contrast(theme[front], theme[back]) >= minimum, `${name}: ${front} on ${back}`)
  }
})

test('colour literals exist only in the token file', () => {
  const folder = fileURLToPath(new URL('src/modules/axiom/', root))
  const sources = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('tokens.ts'),
  )
  assert.ok(sources.length > 20)
  for (const file of sources)
    assert.doesNotMatch(readFileSync(folder + file, 'utf8'), /#[0-9a-f]{6}\b/i, file)
})

test('badges name the status of their domain and keep unknown text', () => {
  assert.match(ui.badge('run', 'passed'), /<\/svg>Aprovado<\/span>$/)
  assert.match(ui.badge('pipeline', 'success'), />Passou</)
  assert.match(ui.badge('check', 'failed'), /tone-fail.*>Diverge</)
  assert.match(ui.badge('source', 'none'), />Sem leitura</)
  const gitlab = [
    ['canceled', 'Cancelado'],
    ['skipped', 'Ignorado'],
    ['manual', 'Manual'],
    ['created', 'Pendente'],
    ['pending', 'Pendente'],
    ['preparing', 'Pendente'],
    ['scheduled', 'Pendente'],
    ['waiting_for_resource', 'Pendente'],
  ] as const
  for (const [status, label] of gitlab) assert.equal(ui.statusOf('pipeline', status).label, label)
  assert.match(ui.badge('pipeline', 'constructor'), /tone-idle.*>constructor</)
  assert.match(ui.badge('run', '<b>'), />&lt;b&gt;</)
})

const hostile = '"><img src=x onerror=alert(1)>'

test('every component escapes external text', () => {
  const form = { csrf: hostile, id: hostile, op: hostile, label: hostile }
  const choice = { value: hostile, title: hostile, text: hostile }
  const markup = [
    ui.button({ label: hostile, id: hostile }),
    ui.linkButton({ label: hostile, href: hostile }),
    ui.textLink({ label: hostile, href: hostile }),
    ui.form(form),
    ui.badge('pipeline', hostile),
    ui.pageHeader({ title: hostile, subtitle: hostile }),
    ui.panel(hostile, ''),
    ui.empty({ title: hostile, text: hostile }),
    ui.notice('warn', hostile, { lead: hostile }),
    ui.banner('fail', hostile, hostile),
    ui.table({ label: hostile, columns: [{ label: hostile }], rowsHtml: [] }),
    ui.twoLines('', hostile),
    ui.code(hostile),
    ui.facts([{ name: hostile, value: hostile }]),
    ui.entry({ title: hostile, detail: hostile, href: hostile, className: hostile }),
    ui.summary(hostile, [{ tone: 'pass', count: 1, label: hostile }]),
    ui.history([hostile]),
    ui.compare(hostile, hostile, hostile),
    ui.steps({ done: 8, href: () => hostile }),
    ui.searchBox(hostile, hostile),
    ui.choices({ name: hostile, legend: hostile, options: [choice], selected: hostile }),
    ui.textArea({ name: hostile, label: hostile, value: hostile, rows: 2, maxLength: 9 }),
    ui.prose([hostile]),
    ui.table({ label: '', columns: [{ label: hostile, quiet: true }], rowsHtml: [] }),
    ui.asset(ui.tile('api', 'run'), '', hostile),
    ui.tabs(hostile, [{ label: hostile, href: hostile, current: true, count: 1 }]),
    ui.searchForm({
      label: hostile,
      placeholder: hostile,
      value: hostile,
      keep: { [hostile]: hostile },
    }),
    ui.statement('warn', 'lock', hostile, hostile),
    ui.contextHeader({ title: hostile, partsHtml: [] }),
    ui.figures([{ name: hostile, value: hostile }]),
    ui.readout([{ name: hostile, text: hostile }]),
    ui.effortCards({
      legend: hostile,
      cards: [{ value: hostile, title: hostile, text: hostile, level: 1 }],
      selected: hostile,
    }),
    ui.effortNote({ value: hostile, title: hostile, text: hostile, aside: hostile }),
    ui.selectField({
      name: hostile,
      label: hostile,
      options: [{ value: hostile, label: hostile }],
      selected: hostile,
    }),
    ui.segments(1, 2, hostile),
    ui.phaseList([{ label: hostile, state: 'done', href: hostile }]),
    ui.expectation(hostile, hostile, false),
    ui.backLink(hostile, hostile),
    ui.crumbLink(hostile, hostile),
    ui.pageTitle({ title: hostile, subtitle: hostile }),
    ui.blockTitle('list', hostile),
    ui.sectionTitle(hostile, 1),
    ui.surface('', hostile),
    ui.mark('idle', 'minus', hostile),
    ui.statusMark({ tone: 'idle', label: hostile }),
    ui.sheetEntry({ href: hostile, title: hostile, detail: hostile }),
    ui.sideBySide(hostile, hostile, true),
    ui.blank({ icon: 'inbox', title: hostile, text: hostile }),
    ui.v2Link({ href: hostile, label: hostile, name: hostile }),
    ui.v2Form({
      csrf: hostile,
      op: hostile,
      id: hostile,
      label: hostile,
      name: hostile,
      fields: { [hostile]: hostile },
    }),
    ui.splitAction('', { href: hostile, name: hostile }),
  ]
  for (const html of markup) assert.doesNotMatch(html, /<img/, html)
})

test('history fills ten slots and describes them in words', () => {
  const html = ui.history(['success', 'failed'])
  assert.equal(html.match(/<i /g)?.length, 10)
  assert.equal(html.match(/class="absent"/g)?.length, 8)
  assert.match(html, /Últimas 2 execuções, da mais antiga à mais recente: passou, falhou/)
  assert.match(ui.history([]), /Sem execuções registradas/)
})

test('comparison marks only readings that differ from the expected value', () => {
  const html = ui.compare('150', '140', '150')
  assert.equal(html.match(/diverged/g)?.length, 1)
  assert.match(html, />Observado: 140</)
})

test('summary orders what needs a decision first and hides zeros', () => {
  const html = ui.summary('Chamados', [
    { tone: 'pass', count: 2, label: 'aprovados' },
    { tone: 'idle', count: 0, label: 'pendentes' },
    { tone: 'fail', count: 1, label: 'reprovado' },
  ])
  assert.ok(html.indexOf('reprovado') < html.indexOf('aprovados'))
  assert.doesNotMatch(html, /pendentes/)
})

test('dates and quantities follow the interface wording', () => {
  const now = new Date(2026, 11, 23, 15, 0)
  const at = (month: number, date: number) => new Date(2026, month, date, 9, 5).toISOString()
  assert.equal(when(at(11, 23), now), 'Hoje, 09:05')
  assert.equal(when(at(11, 22), now), 'Ontem, 09:05')
  assert.equal(when(at(11, 12), now), '12/12/2026, 09:05')
  assert.equal(when('', now), 'Horário desconhecido')
  assert.equal(plural(1, 'critério', 'critérios'), '1 critério')
  assert.equal(plural(0, 'critério', 'critérios'), '0 critérios')
})

test('automation type comes only from the repository name', () => {
  const label = (project: string) => automationKind(project).label
  assert.deepEqual(
    ['g/api', 'g/shop-web', 'g/front', 'g/batch', 'g/k6', 'g/a11y', 'g/reliability'].map(label),
    ['API', 'Front-end', 'Front-end', 'Jobs', 'Performance', 'Acessibilidade', 'Confiabilidade'],
  )
  assert.deepEqual(automationKind('api/therapies'), { label: 'therapies', icon: 'layers' })
})

const observed: Observation = {
  name: 'Total (com teto)',
  status: 'failed',
  expected: '150',
  actual: '140',
  repeat: '140',
  steps: ['GET /combined', '2ª leitura: 140'],
}

const record = (observations: Observation[]) => ({
  stages: analyze({
    title: 'T',
    description: '',
    criteria: [],
    version: 'v1',
    changes: [],
    coverage: [],
    scenarios: [],
    advice: '',
    observations,
  }),
})

test('recorded observations are read back without a new verdict', () => {
  const claimed = { ...observed, name: 'Claimed', status: 'passed' as const, steps: [] }
  assert.deepEqual(checks(record([observed, claimed])), [observed, claimed])
  const running = { stages: record([observed]).stages.slice(0, 5) }
  assert.deepEqual(checks(running), [{ ...observed, steps: [] }])
})

test('records with another shape fall back to plain text', () => {
  assert.equal(checks(record([])), undefined)
  assert.equal(checks({ stages: [] }), undefined)
  const legacy = record([observed])
  legacy.stages[4] = { title: 'Execução', lines: ['Observação 1 (x)\nEsperado: 1'] }
  assert.equal(checks(legacy), undefined)
  const broken = record([observed])
  broken.stages[5]?.lines.push('unexpected')
  assert.equal(checks(broken), undefined)
})
