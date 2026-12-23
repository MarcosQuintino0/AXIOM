import {
  caseHelperPath,
  PORTUGUESE_API,
  specHelperImport,
  type SuiteLayout,
} from './helper-path.js'
import { type ApiScript, fieldPath } from './input.js'
import { literal } from './literal.js'
import { apiCall, type ApprovedCase, captureCheck, caseTitle, resolutionMarkers } from './render.js'

const responseFieldImport = specHelperImport(PORTUGUESE_API.responseField)
const supportImport = specHelperImport(PORTUGUESE_API.support)

/** Escape line separators as in a literal, without the surrounding quotes a reader does not need. */
function plain(value: string) {
  return literal(value).slice(1, -1).replaceAll('\\"', '"')
}

function header(rule: ApprovedCase, script: ApiScript) {
  return [
    '// Escopo: ' + plain(script.scope),
    '// Limite: ' + plain(script.limit),
    '// Produto: ' + plain(rule.product),
    '// Regra: ' + plain(rule.criterion) + ', revisão ' + plain(rule.revision),
    '// Fonte: ' + plain(rule.source),
    ...resolutionMarkers(rule),
  ].join('\n')
}

function comparison(
  rule: ApprovedCase,
  stage: 'api' | 'persistence',
  target: string,
  field: string,
) {
  const check = captureCheck(rule, stage, target, { field, expected: 'expected: esperado' })
  return `    // O valor vem da fonte citada no cabeçalho, nunca da resposta observada.
    const esperado = ${literal(rule.expected)}
    const comparacao = playwrightComparison(${check}, testInfo)`
}

function preparation(requests: ApiScript['setup']) {
  return requests
    .map((request, index) => {
      const step = 'preparo' + (index + 1)
      const label = literal('Preparo ' + (index + 1) + ' (' + request.method + ')')
      return `  const ${step} = await ${apiCall(request)}
  if (${step}.status() !== ${request.status}) {
    throw new Error(${label} + ' devolveu HTTP ' + ${step}.status() + ', previsto ${request.status}')
  }
`
    })
    .join('')
}

function entityCheck(rule: ApprovedCase) {
  if (!rule.entity) return ''
  const { field, value } = rule.entity
  return `
      const idObservado = campoDaResposta(corpo, ${literal(fieldPath(field))})
      expect(idObservado, ${literal('Identidade do registro em ' + field)}).toBe(${literal(value)})`
}

function responseSpec(rule: ApprovedCase, script: ApiScript, { capture }: SuiteLayout) {
  return `${header(rule, script)}
import { expect, test } from '@playwright/test'

import { enviarRequisicao } from '${specHelperImport(caseHelperPath(PORTUGUESE_API, script))}'
import { campoDaResposta } from '${responseFieldImport}'
import { playwrightComparison } from '${specHelperImport(capture)}/comparison-playwright.ts'

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ request }, testInfo) => {
${comparison(rule, 'api', 'response', rule.subject)}

    await comparacao.execute(async () => {
      const resposta = await test.step('Enviar a requisição', () => enviarRequisicao(request))
      expect(resposta.status(), 'Status HTTP antes de ler o campo').toBe(${script.request.status})
      const corpo: unknown = await resposta.json()${entityCheck(rule)}

      const observado = campoDaResposta(corpo, ${literal(fieldPath(rule.subject))})
      comparacao.observe(observado${rule.entity ? ', idObservado' : ''})
      expect(observado, comparacao.label).toBe(esperado)
    })
  })
})
`
}

function responseClient(script: ApiScript) {
  const setup = preparation(script.setup)
  const purpose = setup ? 'Prepara os dados e envia' : 'Envia'
  return `import type { APIRequestContext } from '@playwright/test'

/** ${purpose} a requisição que a spec confere. */
export ${setup ? 'async ' : ''}function enviarRequisicao(request: APIRequestContext) {
${setup}  return ${apiCall(script.request)}
}
`
}

function readFunction(rule: ApprovedCase, status: number) {
  const field = `campoDaResposta(corpo, ${literal(fieldPath(rule.subject))})`
  return `// Cada consulta abre uma conexão nova. A resposta da gravação não serve de prova.
async function consultar(momento: string) {
  return test.step(momento, async () => {
    const leitor = await novaConexao.newContext({ baseURL: labBaseUrl() })
    try {
      const resposta = await lerRecurso(leitor)
      expect(resposta.status(), momento + ', status HTTP').toBe(${status})
      const corpo: unknown = await resposta.json()${entityCheck(rule)}
      return ${rule.entity ? `{ idObservado, valor: ${field} }` : field}
    } finally {
      await leitor.dispose()
    }
  })
}`
}

function readbackSpec(
  rule: ApprovedCase,
  script: ApiScript,
  write: { readback: NonNullable<ApprovedCase['readback']>; status: number },
  { capture }: SuiteLayout,
) {
  const { readback, status: writeStatus } = write
  const hasPreparation = script.setup.length > 1
  const { entity } = rule
  const initial = entity ? '{ idObservado: idInicial, valor: inicial }' : 'inicial'
  const final = entity ? '{ idObservado, valor: observado }' : 'observado'
  const clients = ['gravarRecurso', 'lerRecurso', ...(hasPreparation ? ['prepararDados'] : [])]
  return `${header(rule, script)}
import { expect, request as novaConexao, test } from '@playwright/test'

import { ${clients.join(', ')} } from '${specHelperImport(caseHelperPath(PORTUGUESE_API, script))}'
import { labBaseUrl } from '${supportImport}/base-url.ts'
import { campoDaResposta } from '${responseFieldImport}'
import { playwrightComparison } from '${specHelperImport(capture)}/comparison-playwright.ts'

${readFunction(rule, script.request.status)}

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ request }, testInfo) => {
${comparison(rule, 'persistence', readback.resource, rule.subject)}

    await comparacao.execute(async () => {
      ${hasPreparation ? 'await prepararDados(request)\n      ' : ''}const ${initial} = await consultar('Consulta inicial')
      expect(inicial, ${literal('Valor inicial de ' + rule.subject)}).toBe(${literal(readback.initial)})
      comparacao.beforeWrite(inicial${entity ? ', idInicial' : ''})

      const gravacao = await gravarRecurso(request)
      expect(gravacao.status(), 'Status HTTP da gravação').toBe(${writeStatus})

      const ${final} = await consultar('Consulta após gravar')
      comparacao.observe(observado${entity ? ', idObservado' : ''})
      expect(observado, comparacao.label).toBe(esperado)
    })
  })
})
`
}

function readbackClient(script: ApiScript, write: ApiScript['request']) {
  const setup = preparation(script.setup.slice(0, -1))
  const prepare = `/** Deixa os dados sintéticos prontos antes da consulta inicial. */
export async function prepararDados(request: APIRequestContext) {
${setup}}

`
  return `import type { APIRequestContext } from '@playwright/test'

${setup ? prepare : ''}/** Envia a alteração exercitada pelo caso. */
export function gravarRecurso(request: APIRequestContext) {
  return ${apiCall(write)}
}

/** Lê o mesmo recurso, antes e depois da alteração. */
export function lerRecurso(request: APIRequestContext) {
  return ${apiCall(script.request)}
}
`
}

/** Render a Portuguese API case that keeps the capture contract of the English template. */
export function renderPortugueseApi(
  rule: ApprovedCase,
  script: ApiScript,
  layout: SuiteLayout = PORTUGUESE_API,
) {
  if (!rule.readback)
    return { spec: responseSpec(rule, script, layout), helper: responseClient(script) }
  const write = script.setup.at(-1)
  if (!write) throw new Error('Readback requires a write')
  return {
    spec: readbackSpec(rule, script, { readback: rule.readback, status: write.status }, layout),
    helper: readbackClient(script, write),
  }
}
