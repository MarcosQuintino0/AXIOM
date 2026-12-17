import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { WebScript } from '../../src/modules/automation/project/input.js'
import { renderWeb } from '../../src/modules/automation/project/render.js'
import { loadGenerated } from '../support/load-generated.js'

const request: WebScript = {
  layer: 'frontend',
  domain: 'orders',
  behavior: 'shipping',
  title: 'Calculates the shipping charge',
  suite: 'Order costs',
  scope: 'Cart with free shipping',
  limit: 'No payment',
  actions: [
    { action: 'visit', path: '/cart' },
    { action: 'click', testId: 'expand' },
    { action: 'click', testId: 'calculate' },
  ],
}

function example(profile: 'playwright' | 'cypress', capture = true, click = true) {
  return renderWeb(
    profile,
    {
      decision: 'automate',
      reason: 'reviewed-repeatable-effect',
      product: 'store',
      id: 'ORDER-23',
      criterion: 'shipping-cost',
      revision: '3',
      layer: 'frontend',
      subject: 'charge',
      expected: '0',
      source: 'shipping.md',
    },
    click ? request : { ...request, actions: [{ action: 'visit', path: '/cart' }] },
    capture,
  )
}

interface Target {
  innerText?: string
  textContent: string
  visible: boolean
}

function target(rendered: string, hiddenChild = ''): Target {
  return { innerText: rendered, textContent: rendered + hiddenChild, visible: true }
}

async function exercisePlaywright(
  initial: Target[],
  reads: Target[][],
  capture = true,
  click = true,
) {
  const { helper, spec } = example('playwright', capture, click)
  const order: string[] = []
  let sample: string | undefined
  function visibleRead() {
    const beforeClick = click && !order.includes('calculate')
    if (beforeClick) order.push('sample')
    return (beforeClick ? initial : (reads.shift() ?? [])).filter((element) => element.visible)
  }
  const visibleResult = {
    matches: () => (reads[0] ?? []).filter((element) => element.visible),
    allInnerTexts: () => visibleRead().map((element) => element.innerText),
  }
  const result = {
    matches: () => reads[0] ?? [],
    filter(options: { visible: boolean }) {
      assert.deepEqual(options, { visible: true })
      return visibleResult
    },
  }
  const page = {
    goto: () => order.push('visit'),
    getByTestId: (id: string) => (id === 'charge' ? result : { click: () => order.push(id) }),
  }
  let run: (() => Promise<void>) | undefined
  const register = (_: string, body: (context: { page: typeof page }) => Promise<void>) => {
    run = () => body({ page })
  }
  const step = (_: string, body: () => unknown) => body()
  const expect = Object.assign(
    (locator: Pick<typeof result, 'matches'>) => ({
      toBeVisible() {
        if (click) assert.ok(order.includes('calculate'))
        const matches = locator.matches()
        assert.equal(matches.length, 1, 'Strict visibility check requires a single match')
        assert.ok(matches[0]?.visible)
      },
      toHaveCount(expected: number) {
        if (click) assert.ok(order.includes('calculate'))
        assert.equal(locator.matches().length, expected, 'Result count')
      },
    }),
    {
      poll: (read: () => Promise<string | null>) => ({
        async toBe(expected: string) {
          while (reads.length) {
            if ((await read()) === expected) return
          }
          throw new Error('poll ended')
        },
      }),
    },
  )
  loadGenerated(spec, {
    '@playwright/test': { test: Object.assign(register, { describe: step, step }), expect },
    '../../src/components/orders/shipping.ts': loadGenerated(helper),
    '../../src/support/comparison-playwright.ts': {
      playwrightComparison: () => ({
        execute: (body: () => unknown) => body(),
        discard() {
          sample = undefined
        },
        observe(value: string) {
          sample = value
        },
      }),
    },
  })
  assert.ok(run)
  try {
    await run()
    return { order, sample, error: undefined }
  } catch (error) {
    assert.ok(error instanceof Error)
    return { order, sample, error: error.message }
  }
}

test('the last click runs once even when the target takes several reads to change', async () => {
  const result = await exercisePlaywright(
    [target('6')],
    [[target('6')], [target('4')], [target('0')]],
  )
  assert.deepEqual(result, {
    order: ['visit', 'expand', 'sample', 'calculate'],
    sample: '0',
    error: undefined,
  })
  assert.equal((await exercisePlaywright([], [[target('0')]])).sample, '0')
})

test('an unchanged value cannot pass or leave a stale comparison from a prior poll', async () => {
  for (const initial of ['0', '6']) {
    const result = await exercisePlaywright([target(initial)], [[target('4')], [target(initial)]])
    assert.equal(result.error, 'poll ended')
    assert.equal(result.sample, undefined)
  }
  const wrong = await exercisePlaywright([target('6')], [[target('4')]])
  assert.equal(wrong.error, 'poll ended')
  assert.equal(wrong.sample, '4')
})

test('ambiguous visible matches interrupt the scenario before the final click', async () => {
  const result = await exercisePlaywright([target('6'), target('0')], [[target('0')]])
  assert.equal(result.error, 'Ambiguous result before click')
  assert.deepEqual(result.order, ['visit', 'expand', 'sample'])
})

test('Playwright compares only the rendered text with and without capture or a final click', async () => {
  for (const capture of [true, false])
    for (const click of [true, false]) {
      const reads = [[target('0 ', ' hidden')], [target('0', ' hidden after')]]
      const result = await exercisePlaywright(
        [target('6', ' hidden before')],
        reads,
        capture,
        click,
      )
      assert.equal(result.error, undefined)
      assert.deepEqual(reads, [])
      assert.equal(result.sample, capture ? '0' : undefined)
      assert.equal(result.order.filter((step) => step === 'calculate').length, click ? 1 : 0)
    }
})

test('Playwright ignores a change restricted to a hidden descendant', async () => {
  const result = await exercisePlaywright([target('0', 'before')], [[target('0', 'after')]])
  assert.equal(result.error, 'poll ended')
  assert.equal(result.sample, undefined)
})

test('Playwright clears an earlier mismatch when the final target cannot be read', async () => {
  for (const unreadable of [
    [],
    [target('0'), target('0')],
    [{ ...target('0'), visible: false }],
    [{ textContent: '0', visible: true }],
  ]) {
    const result = await exercisePlaywright([target('6')], [[target('4')], unreadable])
    assert.equal(result.error, 'poll ended')
    assert.equal(result.sample, undefined)
  }
})

function cypressExpect(value: unknown, message?: string) {
  return {
    to: {
      have: {
        length(length: number) {
          assert.ok(Array.isArray(value))
          assert.equal(value.length, length, message)
        },
      },
      equal(expected: unknown) {
        assert.equal(value, expected, message)
      },
    },
    not: {
      to: {
        equal(expected: unknown) {
          assert.notEqual(value, expected, message)
        },
      },
    },
  }
}

function retryCypress(reads: Target[][], verify: (elements: Target[]) => void) {
  let lastError: unknown
  while (reads.length) {
    const elements = reads.shift()
    assert.ok(elements)
    try {
      verify(elements)
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

function exerciseCypress(initial: Target[], reads: Target[][], capture = true, click = true) {
  const { helper, spec } = example('cypress', capture, click)
  const order: string[] = []
  const commands: (() => void)[] = []
  let sample: string | undefined
  const globals = {
    Cypress: { dom: { isVisible: (element: Target) => element.visible } },
    cy: {
      visit: () => commands.push(() => order.push('visit')),
      get(selector: string) {
        const testId = /^\[data-testid="(\w+)"\]$/.exec(selector)?.[1]
        assert.ok(testId)
        return {
          click: () => commands.push(() => order.push(testId)),
          should: (verify: (elements: Target[]) => void) =>
            commands.push(() => retryCypress(reads, verify)),
        }
      },
      document() {
        return {
          then(read: (doc: { querySelectorAll: () => Target[] }) => void) {
            commands.push(() => {
              order.push('sample')
              read({ querySelectorAll: () => initial })
            })
          },
        }
      },
    },
  }
  const evaluate = (source: string, dependencies: Record<string, unknown> = {}) =>
    loadGenerated(
      "const { Cypress, cy, describe, it, afterEach, expect } = require('globals')\n" + source,
      {
        globals: {
          ...globals,
          describe: (_: string, body: () => void) => body(),
          it: (_: string, body: () => void) => body(),
          afterEach: () => {},
          expect: cypressExpect,
        },
        ...dependencies,
      },
    )
  evaluate(spec, {
    '../../src/components/orders/shipping.ts': evaluate(helper),
    '../../src/support/comparison-cypress.ts': {
      cypressComparison: () => ({
        label: 'Central comparison',
        start() {},
        discard() {
          sample = undefined
        },
        observe(value: string) {
          sample = value
        },
      }),
    },
  })
  try {
    for (const command of commands) command()
    return { order, sample, error: undefined }
  } catch (error) {
    assert.ok(error instanceof Error)
    return { order, sample, error: error.message }
  }
}

test('Cypress compares only the rendered text with and without capture or a final click', () => {
  for (const capture of [true, false])
    for (const click of [true, false]) {
      const reads = [[target('0 ', ' hidden')], [target('0', ' hidden after')]]
      const result = exerciseCypress([target('6', ' hidden before')], reads, capture, click)
      assert.equal(result.error, undefined)
      assert.deepEqual(reads, [])
      assert.equal(result.sample, capture ? '0' : undefined)
      assert.deepEqual(result.order, click ? ['visit', 'expand', 'sample', 'calculate'] : ['visit'])
    }
})

test('Cypress clears an earlier mismatch if only a hidden descendant changes after the click', () => {
  const result = exerciseCypress([target('0', 'before')], [[target('4')], [target('0', 'after')]])
  assert.equal(result.error, 'Result unchanged after click')
  assert.equal(result.sample, undefined)
})

test('Cypress clears an earlier mismatch when retrying with an invalid target', () => {
  for (const unreadable of [
    [target('0'), target('0')],
    [{ ...target('0'), visible: false }],
    [{ textContent: '0', visible: true }],
  ]) {
    const result = exerciseCypress([target('6')], [[target('4')], unreadable])
    assert.match(result.error ?? '', /One visible result element|HTML element/)
    assert.equal(result.sample, undefined)
  }
})

for (const [profile, exercise] of [
  ['Playwright', exercisePlaywright],
  ['Cypress', exerciseCypress],
] as const) {
  test(`${profile} reads the visible result among hidden copies in current and legacy projects`, async () => {
    const hiddenCopy = { ...target('stale layout'), visible: false }
    for (const capture of [true, false]) {
      for (const click of [true, false]) {
        const result = await exercise(
          [hiddenCopy, target('6')],
          [[target('0'), hiddenCopy]],
          capture,
          click,
        )
        assert.equal(result.error, undefined)
        assert.equal(result.sample, capture ? '0' : undefined)
      }
    }
  })

  test(`${profile} samples no text before the last click when all copies are hidden`, async () => {
    const hidden = { ...target('0'), visible: false }
    const result = await exercise([hidden, hidden], [[hidden, target('0')]])
    assert.deepEqual(result, {
      order: ['visit', 'expand', 'sample', 'calculate'],
      sample: '0',
      error: undefined,
    })
  })

  test(`${profile} rejects multiple visible copies before or after the last click`, async () => {
    const copies = [target('0'), target('0'), { ...target('other layout'), visible: false }]
    const before = await exercise(copies, [[target('0')]])
    assert.equal(before.error, 'Ambiguous result before click')
    assert.deepEqual(before.order, ['visit', 'expand', 'sample'])
    assert.equal(before.sample, undefined)

    const after = await exercise([target('6')], [copies])
    assert.ok(after.error)
    assert.equal(after.sample, undefined)
  })
}

test('both renderers guard a final click even in projects without comparison capture', () => {
  for (const capture of [true, false]) {
    const cy = example('cypress', capture)
    assert.match(cy.helper, /expand[\s\S]*cy\.document\(\)[\s\S]*calculate/)
    assert.match(cy.spec, /not\.to\.equal\(beforeClick\(\)\)/)
    assert.match(example('playwright', capture).spec, /observed === beforeClick/)
  }
})
