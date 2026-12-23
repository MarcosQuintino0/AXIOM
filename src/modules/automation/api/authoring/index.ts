import { readFileSync } from 'node:fs'

import { requireThat as check } from '../../../../core/shared/assertions.js'

// Shipped as TypeScript source only, so tsconfig.build.json leaves the suite folder out.
const templates = [
  ['conferencia', new URL('./suite/conferencia.ts', import.meta.url)],
  ['teste', new URL('./suite/teste.ts', import.meta.url)],
  ['exposicao', new URL('./suite/exposicao.ts', import.meta.url)],
  ['efeitos', new URL('./suite/efeitos.ts', import.meta.url)],
] as const

const relativeImport = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]*)['"]/gu

/** Point a repository template at the paths it has inside a generated suite. */
export function suiteSource(template: string): string {
  const source = template
    .replaceAll('\r\n', '\n')
    .replace(
      /from '\.\.\/\.\.\/capture\/runner\/(api-capture(?:-model)?)\.js'/gu,
      "from '../../tools/core/$1.ts'",
    )
    .replace(/from '\.\/([\w-]+)\.js'/gu, "from './$1.ts'")
    .replaceAll("from 'playwright/test'", "from '@playwright/test'")
    .replaceAll("from 'playwright/types/testReporter'", "from '@playwright/test/reporter'")
  for (const [, specifier] of source.matchAll(relativeImport))
    check(specifier?.endsWith('.ts'), 'Unrewritten suite template import: ' + specifier)
  return source
}

// Kept outside the capture toolkit, whose published releases have fixed bytes.
const proofTemplates = [
  ['field-state', new URL('./suite/field-state.ts', import.meta.url)],
  ['executed-files', new URL('./suite/executed-files.ts', import.meta.url)],
] as const

function distributed(list: readonly (readonly [string, URL])[]): Record<string, string> {
  return Object.fromEntries(
    list.map(([name, file]) => [
      'src/suporte/' + name + '.ts',
      suiteSource(readFileSync(file, 'utf8')),
    ]),
  )
}

/** Distribute the repository-checked authoring helpers to `src/suporte` of a suite. */
export function authoringFiles(): Record<string, string> {
  return distributed(templates)
}

/** Field state and executed file reporting, which link a sealed review to the execution. */
export function proofFiles(): Record<string, string> {
  return distributed(proofTemplates)
}
