import assert from 'node:assert/strict'
import { test } from 'node:test'

import { icon, type IconName, sprite } from '../../src/modules/automation/maintenance/map/icons.js'
import { waves } from '../../src/modules/automation/maintenance/map/waves.js'

const every: Record<IconName, true> = {
  arrow: true,
  chevron: true,
  cube: true,
  check: true,
  minus: true,
  cross: true,
  question: true,
  plus: true,
  approx: true,
  slash: true,
  dots: true,
  dash: true,
  sun: true,
  moon: true,
  system: true,
  link: true,
  alert: true,
  clock: true,
}
const names = Object.keys(every) as IconName[]

test('the decorative art is complete, self-contained and hidden from screen readers', () => {
  const drawing = sprite()
  const ids = [...drawing.matchAll(/<symbol id="([^"]+)"/gu)].map((match) => match[1])
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(ids.length, names.length)
  for (const name of names) {
    const mark = icon(name)
    assert.match(mark, /^<svg class="icon" aria-hidden="true" focusable="false">/u)
    const target = /href="#([^"]+)"/u.exec(mark)?.[1]
    assert.equal(ids.filter((id) => id === target).length, 1, name)
  }
  const tags = [...drawing.matchAll(/<([a-z]+)/gu)].map((match) => match[1])
  assert.deepEqual([...new Set(tags)].sort(), ['circle', 'path', 'rect', 'svg', 'symbol'])
  const paths = [...waves().matchAll(/<path d="([^"]+)"/gu)].map((match) => match[1]!)
  assert.equal(paths.length, 33)
  for (const data of paths) assert.match(data, /^M[\d.,-]+(C[\d.,-]+ [\d.,-]+ [\d.,-]+)+$/u)
  assert.equal(waves(), waves())
  const output = drawing + names.map(icon).join('') + waves()
  assert.doesNotMatch(output, /url\(|http|<script|<img|<style|xmlns|NaN|Infinity|undefined/iu)
})
