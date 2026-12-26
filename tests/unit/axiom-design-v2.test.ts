import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { styles } from '../../src/modules/axiom/design/styles.js'
import {
  type ColorToken,
  dark,
  light,
  paletteChanges,
  shapePairs,
  textPairs,
} from '../../src/modules/axiom/design/tokens.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { themeScript } from '../../src/modules/axiom/script.js'
import { render } from '../../src/modules/axiom/view.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

type Colors = Record<ColorToken, string>
type Pair = readonly [front: ColorToken, back: ColorToken]

const palettes: Record<string, { dark: Colors; light: Colors }> = { azul: { dark, light } }
for (const [name, change] of Object.entries(paletteChanges))
  palettes[name] = { dark: { ...dark, ...change.dark }, light: { ...light, ...change.light } }
const themes = Object.entries(palettes).flatMap(([name, modes]) => [
  { name: `${name} dark`, colors: modes.dark },
  { name: `${name} light`, colors: modes.light },
])

const guide = readFileSync(new URL('../../docs/design-system-v2.md', import.meta.url), 'utf8')

/** Header and rows of the first table at or after a text of the guide. */
function table(marker: string) {
  const start = guide.indexOf(marker)
  assert.ok(start >= 0, `The guide has no "${marker}"`)
  const lines = guide.slice(start).split(/\r?\n/)
  const first = lines.findIndex((line) => line.startsWith('|'))
  const end = lines.findIndex((line, index) => index > first && !line.startsWith('|'))
  const [header = [], , ...rows] = lines.slice(first, end).map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  )
  return { header, rows }
}

const isToken = (name: string): name is ColorToken => Object.hasOwn(dark, name)
/** Tokens written as code in one cell, such as "`panel` e `rail`". */
function tokensIn(cell = ''): ColorToken[] {
  const names = [...cell.matchAll(/`([a-z-]+)`/g)].map(([, name = '']) => name)
  assert.ok(names.length, `No token in "${cell}"`)
  return names.map((name) => {
    assert.ok(isToken(name), `Unknown token in the guide: ${name}`)
    return name
  })
}

function luminance(color: string) {
  const [red = 0, green = 0, blue = 0] = channels(color).map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}
function channels(color: string) {
  assert.match(color, /^#[0-9A-F]{6}$/)
  return [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
}
function contrast(front: string, back: string) {
  const values = [luminance(front), luminance(back)]
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
}
/** Same result as `color-mix(in srgb, top share, base)` for opaque colours. */
function mix(top: string, share: number, base: string) {
  const under = channels(base)
  const parts = channels(top).map((value, at) => value * share + (under[at] ?? 0) * (1 - share))
  const hex = parts.map((value) =>
    Math.round(value * 255)
      .toString(16)
      .padStart(2, '0'),
  )
  return '#' + hex.join('').toUpperCase()
}

interface Check {
  label: string
  minimum: number
  ratio: (colors: Colors) => number
}
const pairChecks = (pairs: readonly Pair[], minimum: number): Check[] =>
  pairs.map(([front, back]) => ({
    label: `${front} on ${back}`,
    minimum,
    ratio: (colors) => contrast(colors[front], colors[back]),
  }))

/** Every check in every theme, so one run lists all the problems. */
function belowMinimum(checks: Check[]) {
  assert.ok(checks.length)
  return themes.flatMap(({ name, colors }) =>
    checks
      .map(({ label, minimum, ratio }) => ({ label, minimum, value: ratio(colors) }))
      .filter(({ minimum, value }) => value < minimum)
      .map(({ label, minimum, value }) => `${name}: ${label} ${value.toFixed(3)} < ${minimum}`),
  )
}

const guidePairs = (marker: string) =>
  table(marker).rows.flatMap(([front, back]) =>
    tokensIn(front).flatMap((one) => tokensIn(back).map((other): Pair => [one, other])),
  )

test('the contrast formula and the colour mixture agree with known values', () => {
  assert.equal(contrast('#000000', '#FFFFFF'), 21)
  assert.equal(contrast('#777777', '#FFFFFF').toFixed(2), '4.48')
  assert.equal(mix('#FF0000', 0.25, '#0000FF'), '#4000BF')
})

test('the palette tables of the guide repeat the tokens in both modes', () => {
  const roles = (['dark', 'light'] as const).map((mode) => {
    const { header, rows } = table(mode === 'dark' ? 'Modo escuro:' : 'Modo claro:')
    const names = header
      .slice(1)
      .map((name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
    assert.deepEqual(names, Object.keys(palettes))
    return rows.flatMap(([role, ...values]) =>
      tokensIn(role).map((token) => {
        const expected = names.map((name) => palettes[name]?.[mode][token])
        assert.deepEqual(values, expected, `${mode} ${token}`)
        return token
      }),
    )
  })
  assert.ok(roles[0]?.length)
  assert.deepEqual(roles[0], roles[1])
})

test('the eight themes have the same tokens and the stylesheet repeats each value', () => {
  assert.equal(themes.length, 8)
  const names = Object.keys(dark).toSorted()
  for (const mode of ['dark', 'light'] as const) {
    const [root, inside] = mode === 'dark' ? [':root', ''] : [':root.light', ':root.light ']
    for (const [palette, modes] of Object.entries(palettes)) {
      const colors = modes[mode]
      assert.deepEqual(Object.keys(colors).toSorted(), names, `${palette} ${mode}`)
      const scope = `[data-palette=${palette}]`
      const selector = `${root}${scope},${inside}.v2-sample${scope}{`
      const after = styles.split('\n' + selector)[1]
      assert.ok(after, `The stylesheet has no ${selector}`)
      const declared = after
        .slice(0, after.indexOf('}'))
        .split(';')
        .map((item) => item.replace('--', '').split(':'))
      assert.deepEqual(Object.fromEntries(declared), colors, `${palette} ${mode}`)
      for (const color of Object.values(colors)) assert.match(color, /^#[0-9A-F]{6}$/)
    }
    const looks = Object.values(palettes).map((modes) => modes[mode].canvas + modes[mode].action)
    assert.equal(new Set(looks).size, looks.length, `Two palettes look the same in ${mode}`)
  }
})

test('settings, the saved preference and the guide accept the same palettes', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-design-v2-'))
  const lab = await laboratory()
  const space = new Workspace(lab.profile, { folder, demo: true, allowAssistant: false, delay: 1 })
  context.after(async () => {
    await space.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const html = render(space, new URLSearchParams('view=settings'), 'key')
  const offered = [...html.matchAll(/data-tone="([a-z]+)"/g)].map(([, name]) => name)
  const saved = /\[([a-z',]+)\]\.includes\(tone\)/.exec(themeScript)?.[1]
  const documented = table('| Paleta | Valor em').rows.map(([, value]) =>
    value?.replaceAll('`', ''),
  )
  const expected = Object.keys(palettes)
  assert.deepEqual(offered, expected)
  assert.deepEqual(saved?.replaceAll("'", '').split(','), expected)
  assert.deepEqual(documented, expected)
  assert.match(html, /<html [^>]*data-palette="azul"/)
})

test('approved text pairs reach 4.5:1 in the eight themes', () => {
  const pairs = [...textPairs, ...guidePairs('| Texto | Fundo |')]
  assert.deepEqual(belowMinimum(pairChecks(pairs, 4.5)), [])
})

test('marks that carry meaning reach 3:1 in the eight themes', () => {
  const pairs = [...shapePairs, ...guidePairs('| Marca visual | Fundo |')]
  assert.deepEqual(belowMinimum(pairChecks(pairs, 3)), [])
})

test('text over a mixed background reaches 4.5:1 in the eight themes', () => {
  const mixtures: [front: ColorToken, top: ColorToken, percent: number, base: ColorToken][] = [
    ['on-action', 'action', 90, 'text'],
    ['action', 'action', 10, 'selected'],
    ['text-muted', 'canvas', 70, 'panel'],
  ]
  const checks = mixtures.map(([front, top, percent, base]): Check => {
    const css = `color-mix(in srgb,var(--${top}) ${percent}%,var(--${base}))`
    assert.ok(styles.includes(css), `The stylesheet no longer has ${css}`)
    return {
      label: `${front} on ${css}`,
      minimum: 4.5,
      ratio: (colors) => contrast(colors[front], mix(colors[top], percent / 100, colors[base])),
    }
  })
  assert.deepEqual(belowMinimum(checks), [])
})

test('the border of every field reaches 3:1 in the eight themes', () => {
  const rules = [
    ...styles.matchAll(/([^{}]*(?:textarea|select|\.search|\.input)\b[^{}]*)\{([^{}]*)\}/g),
  ]
  const checks = rules.flatMap(([, selector = '', body = '']) => {
    const token = /border(?:-color)?:(?:1px solid )?var\(--([a-z-]+)\)/.exec(body)?.[1]
    if (token === undefined) return []
    assert.ok(isToken(token), token)
    return pairChecks(
      [
        [token, 'panel'],
        [token, 'canvas'],
      ],
      3,
    ).map((check) => ({
      ...check,
      label: `${selector.trim()} · ${check.label}`,
    }))
  })
  assert.deepEqual(belowMinimum(checks), [])
})
