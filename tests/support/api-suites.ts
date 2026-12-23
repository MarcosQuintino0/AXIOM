import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import type { ApiScript } from '../../src/modules/automation/project/input.js'
import { type ApprovedCase, renderApi } from '../../src/modules/automation/project/render.js'
import { renderPortugueseApi } from '../../src/modules/automation/project/render-portuguese.js'
import { scaffold } from '../../src/modules/automation/project/scaffold.js'
import { loadGenerated } from './load-generated.js'

/** Frozen copy of the reader that suites created before the Portuguese layout keep on disk. */
const LEGACY_RESPONSE_FIELD = `/** Read only fields that the JSON response actually contains. */
export function responseField(body: unknown, path: readonly string[]): unknown {
  let field = body
  for (const key of path) {
    if (field === null || typeof field !== 'object' || !Object.hasOwn(field, key)) return undefined
    field = (field as Record<string, unknown>)[key]
  }
  return field
}
`

function portugueseReader() {
  return scaffold('api', 'orders', 'store')['src/suporte/campo-da-resposta.ts']
}

/** Both API templates share one capture contract and differ in folders and language. */
export const API_TEMPLATES = [
  {
    name: 'existing English suite',
    support: '../../src/support/',
    render: (rule: ApprovedCase, script: ApiScript) => renderApi(rule, script, true),
    modules: (helper: string) => ({
      '../../src/clients/orders/apply-discount.ts': loadGenerated(helper),
      '../../src/clients/response-field.ts': loadGenerated(LEGACY_RESPONSE_FIELD),
    }),
    expected: 'const expected = ',
    preparation: /prepare/,
    steps: { initial: 'Initial readback', final: 'Final readback' },
    failures: {
      entity: /Entity field/,
      initial: /Initial readback field/,
      write: /Write HTTP status/,
      final: /Final readback HTTP status/,
    },
  },
  {
    name: 'new Portuguese suite',
    support: '../../src/suporte/',
    render: renderPortugueseApi,
    modules: (helper: string) => ({
      '../../src/clientes/orders/apply-discount.ts': loadGenerated(helper),
      '../../src/suporte/campo-da-resposta.ts': loadGenerated(portugueseReader()),
    }),
    expected: 'const esperado = ',
    preparation: /prepar/i,
    steps: { initial: 'Consulta inicial', final: 'Consulta após gravar' },
    failures: {
      entity: /Identidade do registro/,
      initial: /Valor inicial de/,
      write: /Status HTTP da gravação/,
      final: /Consulta após gravar, status HTTP/,
    },
  },
] as const

export type ApiTemplate = (typeof API_TEMPLATES)[number]

/** Rearrange a new suite as the generator laid it out before the Portuguese layout. */
export function asExistingEnglishSuite(project: string) {
  const at = (path: string) => join(project, path)
  renameSync(at('src/suporte'), at('src/support'))
  unlinkSync(at('src/support/campo-da-resposta.ts'))
  rmSync(at('src/clientes'), { recursive: true })
  mkdirSync(at('src/clients'))
  writeFileSync(at('src/clients/response-field.ts'), LEGACY_RESPONSE_FIELD)
  const config = readFileSync(at('playwright.config.ts'), 'utf8')
  writeFileSync(at('playwright.config.ts'), config.replaceAll('src/suporte/', 'src/support/'))
  return readdirSync(at('src')).sort()
}
