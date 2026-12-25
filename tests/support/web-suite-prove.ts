import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, type TestContext } from 'node:test'

import { type ProveOptions, proveSuite } from '../../src/modules/automation/web/prove/index.js'
import { makeRunnable, type PlanParts, planText, put, specText, webSuite } from './web-suite.js'
import { startWebApp } from './web-suite-app.js'
import { FULL, helpers } from './web-suite-tests.js'

/** One synthetic application for the file, and proofs of suites written against it. */
export function proofs() {
  let app: Awaited<ReturnType<typeof startWebApp>>

  before(async () => {
    app = await startWebApp()
  })
  after(() => app.close())

  return async function prove(
    context: TestContext,
    tests: string,
    plan: PlanParts = {},
    spec = specText(`${helpers}\n${tests}`),
    options: Partial<ProveOptions> = {},
  ) {
    const { suite } = webSuite(context)
    makeRunnable(suite, app.url)
    put(suite, 'tests/itens/salvar.spec.ts', spec)
    put(suite, 'tools/plano.json', planText(plan))
    const started = Date.now()
    const result = await proveSuite(suite, { ...FULL, ...options })
    context.diagnostic(`${result.veredito} em ${Date.now() - started} ms`)
    assert.ok(!existsSync(join(suite, '.prova-tmp')), 'temporary files remain')
    return { result, suite }
  }
}

export const reasons = (result: { motivos: (string | { codigo: string })[] }) =>
  result.motivos.map((item) => (typeof item === 'string' ? item : item.codigo))
