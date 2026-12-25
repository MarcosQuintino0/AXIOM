import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createSuite } from '../../src/modules/automation/web/create.js'
import { PLAN_FILE } from '../../src/modules/automation/web/files.js'

const playwright = fileURLToPath(new URL('../../node_modules/playwright', import.meta.url))

export function put(root: string, path: string, content: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), content)
}

export interface PlanParts {
  cases?: object[]
  rules?: object[]
  questions?: object[]
  defects?: object[]
  skipped?: object[]
  accepted?: object[]
  sources?: object[]
}

const QUESTIONS_FILE = 'docs/perguntas-e-respostas.md'

const RULE_TEXT = 'o item aparece na lista com o nome e a quantidade informados'

export const RULE = { id: 'IT-R1', texto: 'Salvar mostra o item', fonte: 'F1', trecho: RULE_TEXT }
export const CASE = { id: 'IT-01', regra: 'IT-R1', tipo: 'positivo', risco: 'critico' }

export function planText(parts: PlanParts = {}) {
  return JSON.stringify({
    schema: 1,
    sistema: 'demo',
    fontes: parts.sources ?? [{ id: 'F1', tipo: 'documento', arquivo: '../docs/regra.md' }],
    regras: parts.rules ?? [RULE],
    casos: parts.cases ?? [CASE],
    perguntas: parts.questions ?? [],
    defeitos: parts.defects ?? [],
    semTeste: parts.skipped ?? [],
    sabotagemAceita: parts.accepted ?? [],
  })
}

export function specText(tests: string) {
  return `import { identidade } from '../../tools/identidade.ts'
import { expect, test } from '../../suporte/teste.ts'

test.describe('Itens', () => {
${tests}
})
`
}

/** A generated suite beside its source document, inside a temporary workspace. */
export function webSuite(context: TestContext) {
  const workspace = mkdtempSync(join(tmpdir(), 'qa-web-'))
  context.after(() => rmSync(workspace, { recursive: true, force: true }))
  const suite = join(workspace, 'suite')
  createSuite(suite, 'demo')
  put(workspace, 'docs/regra.md', `# Itens\n\n- Ao salvar, **${RULE_TEXT}**.\n`)
  put(suite, PLAN_FILE, planText())
  put(suite, QUESTIONS_FILE, '# Perguntas\n\n## P1\n')
  return { workspace, suite }
}

/**
 * Point the suite at this repository's Playwright, so that no package is installed. The suite's own
 * type check and lint need their dependencies and are replaced by a no-op here.
 */
export function makeRunnable(suite: string, url: string) {
  const modules = join(suite, 'node_modules')
  mkdirSync(join(modules, '@playwright', 'test'), { recursive: true })
  symlinkSync(playwright, join(modules, 'playwright'), 'junction')
  const shim = 'node_modules/@playwright/test/'
  put(
    suite,
    shim + 'package.json',
    JSON.stringify({
      name: '@playwright/test',
      exports: {
        '.': { import: './index.mjs', require: './index.js' },
        './package.json': './package.json',
      },
    }),
  )
  put(suite, shim + 'index.js', "module.exports = require('playwright/test')\n")
  put(
    suite,
    shim + 'index.mjs',
    "export * from 'playwright/test'\nexport { default } from 'playwright/test'\n",
  )
  put(suite, shim + 'cli.js', "require('../../playwright/cli.js')\n")
  const manifest = JSON.parse(readFileSync(join(suite, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
  manifest.scripts.conferir = 'node --version'
  put(suite, 'package.json', JSON.stringify(manifest))
  put(suite, '.env', `QA_BASE_URL=${url}\n`)
}
