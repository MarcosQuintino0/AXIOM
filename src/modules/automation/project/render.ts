import type { planAutomation } from '../decision/index.js'
import { caseHelperPath, LEGACY_API, specHelperImport, WEB } from './helper-path.js'
import { type ApiScript, fieldPath, testId, type WebScript } from './input.js'
import { literal } from './literal.js'
import { playwrightWebSteps } from './playwright-evidence.js'
import { webPreparation } from './web-preparation.js'

export type ApprovedCase = Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>
type WebProfile = 'playwright' | 'cypress'

const responseFieldImport = specHelperImport(LEGACY_API.responseField)

/** Link a resumed case to its recorded clarification and ruling. */
export function resolutionMarkers(rule: ApprovedCase) {
  return [
    ...(rule.resolutionToken ? ['// Clarification: ' + rule.resolutionToken] : []),
    ...(rule.rulingToken ? ['// Ruling: ' + rule.rulingToken] : []),
  ]
}

function header(rule: ApprovedCase, script: ApiScript | WebScript) {
  return [
    '// Scope: ' + literal(script.scope),
    '// Limit: ' + literal(script.limit),
    '// Product: ' + literal(rule.product),
    '// Rule: ' + literal(rule.criterion) + ' revision ' + literal(rule.revision),
    '// Source: ' + literal(rule.source),
    ...resolutionMarkers(rule),
  ].join('\n')
}

/** Append the reserved case ID to the behavioral title. */
export function caseTitle(rule: ApprovedCase, script: ApiScript | WebScript) {
  return literal(script.title + ' [' + rule.id + ']')
}

/** Encode the comparison identity that the capture adapter publishes. */
export function captureCheck(
  rule: ApprovedCase,
  stage: 'ui' | 'api' | 'persistence',
  target: string,
  { field, expected = 'expected' }: { field: string; expected?: string },
) {
  const identity = rule.entity ? `, entityField: ${literal(rule.entity.field)}` : ''
  return `{ caseId: ${literal(rule.id)}, product: ${literal(rule.product)}, subject: { stage: '${stage}', target: ${literal(target)}, field: ${literal(field)} }, ${expected}${identity} }`
}

function playwrightTextCheck(click: boolean, capture: boolean, expected: string, indent: string) {
  return [
    'await expect.poll(async () => {',
    ...(capture ? ['  comparison.discard()'] : []),
    '  const texts = await result.filter({ visible: true }).allInnerTexts()',
    '  const [observed] = texts',
    "  if (texts.length !== 1 || typeof observed !== 'string') return null",
    ...(click ? ['  if (observed === beforeClick) return null'] : []),
    ...(capture ? ['  comparison.observe(observed)'] : []),
    '  return observed',
    (capture ? '}, { message: comparison.label })' : '})') + '.toBe(' + expected + ')',
  ].join('\n' + indent)
}

function legacyPlaywrightWeb(
  rule: ApprovedCase,
  script: WebScript,
  action: ReturnType<typeof webPreparation>,
) {
  const provider = specHelperImport(caseHelperPath(WEB, script))
  return `${header(rule, script)}
import { expect, test } from '@playwright/test'

import { prepareResult } from ${literal(provider)}

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ page }) => {
    const ${action.binding} = await prepareResult(page)

    await expect(result.filter({ visible: true })).toHaveCount(1)
    ${playwrightTextCheck(action.click, false, literal(rule.expected), '    ')}
  })
})
`
}

function responseSteps(script: ApiScript, indent: string) {
  return [
    'const response = await sendRequest(request)',
    `expect(response.status(), 'HTTP status before reading the business field').toBe(${script.request.status})`,
    'const body: unknown = await response.json()',
  ]
    .map((line) => indent + line)
    .join('\n')
}

function legacyApi(rule: ApprovedCase, script: ApiScript) {
  return `${header(rule, script)}
import { expect, test } from '@playwright/test'

import { sendRequest } from '${specHelperImport(caseHelperPath(LEGACY_API, script))}'
import { responseField } from '${responseFieldImport}'

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ request }) => {
${responseSteps(script, '    ')}

    expect(responseField(body, ${literal(fieldPath(rule.subject))}), ${literal(rule.subject)}).toBe(${literal(rule.expected)})
  })
})
`
}

function cypressSpec(rule: ApprovedCase, script: WebScript, subject: string, capture: boolean) {
  const action = webPreparation('cypress', script, subject)
  const setup = capture
    ? `\n  const comparison = cypressComparison(${captureCheck(rule, 'ui', subject, { field: 'text' })})
  afterEach(comparison.publish)`
    : ''
  return {
    spec: `${header(rule, script)}
import { prepareResult } from '${specHelperImport(caseHelperPath(WEB, script))}'
${capture ? "import { cypressComparison } from '../../src/support/comparison-cypress.ts'\n" : ''}
describe(${literal(script.suite)}, () => {
  const expected = ${literal(rule.expected)}${setup}

  it(${caseTitle(rule, script)}, () => {${capture ? '\n    comparison.start()' : ''}
    const ${action.binding} = prepareResult()

    result.should(($result) => {${capture ? '\n      comparison.discard()' : ''}
      const visibleResults = Array.from($result).filter((element) => Cypress.dom.isVisible(element))
      expect(visibleResults, 'One visible result element').to.have.length(1)
      const field = visibleResults[0]
      const observed = field?.innerText
      if (typeof observed !== 'string') throw new Error('Result must be an HTML element')
      ${action.click ? "expect(observed, 'Result unchanged after click').not.to.equal(beforeClick())\n      " : ''}${capture ? 'comparison.observe(observed)\n      ' : ''}expect(observed${capture ? ', comparison.label' : ''}).to.equal(expected)
    })
  })
})
`,
    helper: action.helper,
  }
}

/** Keep the expected text in the spec and the page interactions in a component. */
export function renderWeb(
  profile: WebProfile,
  rule: ApprovedCase,
  script: WebScript,
  capture: boolean,
) {
  const subject = testId(rule.subject)
  if (profile === 'cypress') return cypressSpec(rule, script, subject, capture)
  const action = webPreparation('playwright', script, subject)
  return {
    spec: !capture
      ? legacyPlaywrightWeb(rule, script, action)
      : `${header(rule, script)}
import { expect, test } from '@playwright/test'

import { prepareResult } from '${specHelperImport(caseHelperPath(WEB, script))}'
import { playwrightComparison } from '../../src/support/comparison-playwright.ts'

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ page }, testInfo) => {
    const expected = ${literal(rule.expected)}
    const comparison = playwrightComparison(${captureCheck(rule, 'ui', subject, { field: 'text' })}, testInfo)

    await comparison.execute(async () => {
      const ${action.binding} = await test.step(${literal(playwrightWebSteps.prepare.title)}, () => prepareResult(page))
      await test.step(${literal(playwrightWebSteps.visibility.title)}, () => expect(result.filter({ visible: true })).toHaveCount(1))

      await test.step(${literal(playwrightWebSteps.read.title)}, async () => {
        ${playwrightTextCheck(action.click, true, 'expected', '        ')}
      })
    })
  })
})
`,
    helper: action.helper,
  }
}

/** Encode one declarative request as a Playwright HTTP call. */
export function apiCall(request: ApiScript['request']) {
  if (request.method === 'GET') {
    return 'request.get(' + literal(request.path) + ', { maxRedirects: 0 })'
  }
  return `request.${request.method.toLowerCase()}(${literal(request.path)}, {
    maxRedirects: 0,
    headers: { 'content-type': 'application/json' },
    data: ${literal(JSON.stringify(request.data))},
  })`
}

function preparation(requests: ApiScript['setup']) {
  return requests
    .map((request, index) => {
      const step = 'preparation' + (index + 1)
      const label = literal('Preparation ' + (index + 1) + ' (' + request.method + ')')
      const call = apiCall(request)
      return `  const ${step} = await ${call}
  if (${step}.status() !== ${request.status}) {
    throw new Error(${label} + ' returned HTTP ' + ${step}.status() + ', expected ${request.status}')
  }
`
    })
    .join('')
}

function readEntity(rule: ApprovedCase) {
  if (!rule.entity) return ''
  const { field, value } = rule.entity
  return `
      const entityId = responseField(body, ${literal(fieldPath(field))})
      expect(entityId, ${literal('Entity field ' + field)}).toBe(${literal(value)})`
}

function readbackSpec(
  rule: ApprovedCase,
  script: ApiScript,
  readback: NonNullable<ApprovedCase['readback']>,
  writeStatus: number,
) {
  const hasPreparation = script.setup.length > 1
  const businessField = `responseField(body, ${literal(fieldPath(rule.subject))})`
  const readResult = rule.entity ? `{ entityId, value: ${businessField} }` : businessField
  const initial = rule.entity ? '{ entityId: initialEntityId, value: initial }' : 'initial'
  const final = rule.entity ? '{ entityId, value: observed }' : 'observed'
  return `${header(rule, script)}
import { expect, request as isolatedRequest, test } from '@playwright/test'

import { ${hasPreparation ? 'prepare, ' : ''}readResource, writeResource } from '${specHelperImport(caseHelperPath(LEGACY_API, script))}'
import { responseField } from '${responseFieldImport}'
import { labBaseUrl } from '../../src/support/base-url.ts'
import { playwrightComparison } from '../../src/support/comparison-playwright.ts'

async function readField(label: string) {
  return test.step(label, async () => {
    const reader = await isolatedRequest.newContext({ baseURL: labBaseUrl() })
    try {
      const response = await readResource(reader)
      expect(response.status(), label + ' HTTP status').toBe(${script.request.status})
      const body: unknown = await response.json()${readEntity(rule)}
      return ${readResult}
    } finally {
      await reader.dispose()
    }
  })
}

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ request }, testInfo) => {
    const expected = ${literal(rule.expected)}
    const comparison = playwrightComparison(${captureCheck(rule, 'persistence', readback.resource, { field: rule.subject })}, testInfo)

    await comparison.execute(async () => {
      ${hasPreparation ? 'await prepare(request)\n      ' : ''}const ${initial} = await readField('Initial readback')
      expect(initial, ${literal('Initial readback field ' + rule.subject)}).toBe(${literal(readback.initial)})
      comparison.beforeWrite(initial${rule.entity ? ', initialEntityId' : ''})

      const response = await writeResource(request)
      expect(response.status(), 'Write HTTP status').toBe(${writeStatus})

      const ${final} = await readField('Final readback')
      comparison.observe(observed${rule.entity ? ', entityId' : ''})
      expect(observed, comparison.label).toBe(expected)
    })
  })
})
`
}

function readbackClient(script: ApiScript, write: ApiScript['request']) {
  const setup = preparation(script.setup.slice(0, -1))
  return `import type { APIRequestContext } from '@playwright/test'

${setup ? `export async function prepare(request: APIRequestContext) {\n${setup}}\n\n` : ''}export function writeResource(request: APIRequestContext) {
  return ${apiCall(write)}
}

export function readResource(request: APIRequestContext) {
  return ${apiCall(script.request)}
}
`
}

/** Keep status and field checks visible while the client handles HTTP request details. */
export function renderApi(rule: ApprovedCase, script: ApiScript, capture: boolean) {
  if (rule.entity && !capture) throw new Error('Entity verification requires comparison support')
  if (rule.readback) {
    const write = script.setup.at(-1)
    if (!capture || !write) throw new Error('Readback requires comparison support and a write')
    return {
      spec: readbackSpec(rule, script, rule.readback, write.status),
      helper: readbackClient(script, write),
    }
  }
  return {
    spec: !capture
      ? legacyApi(rule, script)
      : `${header(rule, script)}
import { expect, test } from '@playwright/test'

import { sendRequest } from '${specHelperImport(caseHelperPath(LEGACY_API, script))}'
import { responseField } from '${responseFieldImport}'
import { playwrightComparison } from '../../src/support/comparison-playwright.ts'

test.describe(${literal(script.suite)}, () => {
  test(${caseTitle(rule, script)}, async ({ request }, testInfo) => {
    const expected = ${literal(rule.expected)}
    const comparison = playwrightComparison(${captureCheck(rule, 'api', 'response', { field: rule.subject })}, testInfo)

    await comparison.execute(async () => {
${responseSteps(script, '      ')}${readEntity(rule)}

      const observed = responseField(body, ${literal(fieldPath(rule.subject))})
      comparison.observe(observed${rule.entity ? ', entityId' : ''})
      expect(observed, comparison.label).toBe(expected)
    })
  })
})
`,
    helper: `import type { APIRequestContext } from '@playwright/test'

export ${script.setup.length ? 'async ' : ''}function sendRequest(request: APIRequestContext) {
${preparation(script.setup)}  return ${apiCall(script.request)}
}
`,
  }
}
