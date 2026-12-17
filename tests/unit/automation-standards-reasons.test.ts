import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calls, syntax } from '../../src/modules/automation/standards/ast.js'
import type { Finding, Selection } from '../../src/modules/automation/standards/model.js'
import {
  checkDeclaration,
  checkFileName,
  checkHeader,
} from '../../src/modules/automation/standards/names.js'

const selection: Selection = {
  project: '.',
  profile: 'playwright',
  specRoot: 'tests',
  generated: true,
}

test('spec-name findings identify the incompatible path segment or suffix', () => {
  for (const [path, profile, reason] of [
    ['tests/checkout/shipping.spec.js', 'playwright', /generated specs require.*\.spec\.ts/i],
    ['tests/cart/shipping.cy.js', 'cypress', /generated specs require.*\.cy\.ts/i],
    ['tests/cart/shipping.test.ts', 'api', /runner suffix \.spec/],
    ['tests/shipping.spec.ts', 'playwright', /one domain directory/],
    ['tests/cart/fees/shipping.spec.ts', 'playwright', /one domain directory/],
    ['tests/Private_Cart/shipping.spec.ts', 'playwright', /domain directory.*lowercase/],
    ['tests/cart/Private_Quote.spec.ts', 'playwright', /behavior file name.*lowercase/],
  ] as const) {
    const notes: Finding[] = []
    checkFileName(path, { ...selection, profile }, notes)
    assert.equal(notes.length, 1)
    assert.equal(notes[0]?.code, 'spec-name')
    assert.equal(notes[0]?.severity, 'blocker')
    assert.match(notes[0]?.message ?? '', reason)
    assert.doesNotMatch(notes[0]?.message ?? '', /Private_/)
  }
  const notes: Finding[] = []
  checkFileName('tests/cart/shipping.spec.js', { ...selection, generated: false }, notes)
  assert.deepEqual(notes, [])
})

test('missing-header-fields distinguishes absent labels from blank values without quoting content', () => {
  const file = 'tests/cart/shipping.spec.ts'
  const { source } = syntax({
    file,
    text: "// Escopo: ' '\n// Source: synthetic private prose\nexport {}",
  })
  const notes: Finding[] = []
  checkHeader(source, notes)
  assert.equal(notes.length, 1)
  const [note] = notes
  assert.equal(note?.code, 'missing-header-fields')
  assert.equal(note?.severity, 'blocker')
  assert.match(note?.message ?? '', /Scope is blank.*Limit is missing/)
  assert.doesNotMatch(note?.message ?? '', /Source|synthetic private prose/)

  const absent: Finding[] = []
  checkHeader(syntax({ file, text: 'export {}' }).source, absent)
  assert.match(absent[0]?.message ?? '', /Scope is missing.*Limit is missing.*Source is missing/)

  const prose: Finding[] = []
  checkHeader(syntax({ file, text: '// Unstructured prose\nexport {}' }).source, prose)
  assert.equal(prose[0]?.code, 'unstructured-header')
  assert.equal(prose[0]?.severity, 'review')
})

test('case-id findings distinguish omissions, syntax and malformed IDs without exposing titles', () => {
  for (const [title, reason] of [
    ['Synthetic private behavior', /missing.*\[ID\] suffix/],
    ['Synthetic private behavior [KNOWN-1', /brackets.*\[ID\] suffix/],
    ['Synthetic private behavior [KNOWN-1] continues', /end of the case title/],
    ['Synthetic private behavior[KNOWN-1]', /space before/],
    ['Synthetic private behavior []', /empty/],
    ['Synthetic private behavior [!KNOWN-1]', /ID must start/],
    ['Synthetic private behavior [KNOWN 1]', /ID must start/],
    ['Synthetic private behavior [KNOWN-1, KNOWN-2]', /multiple IDs/],
    ['Synthetic private behavior [KNOWN-1][KNOWN-2]', /multiple IDs/],
    ['[KNOWN-1]', /missing.*behavioral description/],
  ] as const) {
    const notes: Finding[] = []
    const parsed = syntax({
      file: 'tests/cart/shipping.spec.ts',
      text:
        "import { test } from '@playwright/test'\n" +
        "test.describe('Shipping', () => test(" +
        JSON.stringify(title) +
        ', () => {}))',
    })
    for (const call of calls(parsed.source)) checkDeclaration(call, parsed, 'playwright', notes)
    assert.equal(notes.length, 1)
    const [note] = notes
    assert.equal(note?.code, 'case-id')
    assert.equal(note?.severity, 'blocker')
    assert.match(note?.message ?? '', reason)
    assert.doesNotMatch(note?.message ?? '', /Synthetic private behavior|KNOWN-\d/)
  }
})

test('a behavioral description can contain brackets before a valid final ID', () => {
  const notes: Finding[] = []
  const parsed = syntax({
    file: 'tests/cart/shipping.spec.ts',
    text:
      "import { test } from '@playwright/test'\n" +
      "test.describe('Shipping', () => test('Shows fees [domestic] [SHIP-1]', () => {}))",
  })
  const cases = [...calls(parsed.source)].flatMap((call) => {
    const { declared } = checkDeclaration(call, parsed, 'playwright', notes)
    return declared ? [declared.id] : []
  })
  assert.deepEqual(cases, ['SHIP-1'])
  assert.deepEqual(notes, [])
})
