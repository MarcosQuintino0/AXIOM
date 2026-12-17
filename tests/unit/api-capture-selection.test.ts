import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calls, syntax } from '../../src/modules/automation/standards/ast.js'
import { runnerPath } from '../../src/modules/automation/standards/runner.js'

test('only API specs recognize the canonical local capture fixture as a Playwright runner', () => {
  function name(path: string, profile: 'api' | 'playwright' = 'api') {
    const { source, checker } = syntax({
      file: 'tests/calendar/new.spec.ts',
      line: 1,
      column: 1,
      text:
        "import { test as check } from '" + path + "'\ncheck('creates a slot [X1]',async()=>{})",
    })
    const call = [...calls(source)][0]
    assert.ok(call)
    return runnerPath(call.expression, checker, profile).name
  }
  assert.equal(name('../../tools/core/api-capture.ts'), 'test')
  assert.equal(name('../../tools/core/api-capture.ts', 'playwright'), undefined)
  assert.equal(name('../tools/core/api-capture.ts'), undefined)
  assert.equal(name('../../tools/custom/api-capture.ts'), undefined)
  assert.equal(name('@playwright/test'), 'test')
})
