import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  type PathLike,
  type PathOrFileDescriptor,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  type WriteFileOptions,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'

import { deliveryIdentity } from '../../src/modules/automation/delivery.js'
import { evaluateTrace } from '../../src/modules/automation/diagnostics/evidence.js'
import { requireDoctorInput } from '../../src/modules/automation/diagnostics/validation.js'
import { projectCommand } from '../../src/modules/automation/project/index.js'
import { asExistingEnglishSuite } from '../support/api-suites.js'

type Layer = 'frontend' | 'backend'

function environment(context: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'qa-project-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'qa-intelligence')
  const workspace = join(directory, 'automation')
  mkdirSync(root)
  const run = (...args: string[]) => projectCommand(root, args)
  const save = (name: string, value: unknown) =>
    writeFileSync(join(root, name), JSON.stringify(value))
  const generate = (name: string, facts: unknown, script: unknown) => {
    save('facts.json', facts)
    save('script.json', script)
    return run('generate', workspace, name, 'facts.json', 'script.json')
  }
  return { directory, root, workspace, run, generate, save }
}

function facts(layer: Layer, expected: string | number | boolean | null = 'Grátis') {
  return {
    id: 'FRETE-01',
    product: 'loja',
    criterion: 'C-01',
    revision: '7',
    layer,
    subject: layer === 'frontend' ? 'frete-resultado' : 'shipping.items.0.cost',
    authorization: 'lab',
    feasibility: 'repeatable',
    value: 'recurring',
    sources: [
      {
        kind: 'requirement',
        ref: 'docs/frete.md#limite',
        revision: '7',
        status: 'approved',
        reviewer: 'qa',
        expected,
      },
    ],
  }
}

const spec = {
  domain: 'frete',
  behavior: 'gratuidade-no-limite',
  suite: 'Carrinho · Cotação de frete',
  title: 'Exibe Grátis quando o total é R$ 200',
  scope: 'Cotação para carrinho com total de R$ 200',
  limit: 'Cobre a resposta a uma cotação no limite',
}

const browser = {
  ...spec,
  actions: [
    { action: 'visit', path: '/carrinho' },
    { action: 'fill', testId: 'subtotal', value: '200' },
    { action: 'click', testId: 'calcular-frete' },
  ],
}

function contents(base: string, path: string) {
  return readFileSync(join(base, path), 'utf8')
}

function importedHelper(specPath: string, symbol: string) {
  const imported = readFileSync(specPath, 'utf8')
    .split('\n')
    .find((line) => line.startsWith('import { ' + symbol + ' } from '))
  const target = imported?.match(/from ['"]([^'"]+)['"]/u)?.[1]
  assert.ok(target, 'Expected a generated import of ' + symbol)
  const path = resolve(dirname(specPath), target)
  assert.ok(existsSync(path), 'Expected the imported helper to be present at ' + path)
  return path
}

test('scaffolds independent browser and API projects with explicit identities', (context) => {
  const { run, workspace } = environment(context)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web-playwright', 'loja')
  run('create', workspace, 'cypress', 'web-cypress', 'loja')
  run('create', workspace, 'api', 'api-playwright', 'loja')
  for (const [profile, name, config] of [
    ['playwright', 'web-playwright', 'playwright.config.ts'],
    ['cypress', 'web-cypress', 'cypress.config.ts'],
    ['api', 'api-playwright', 'playwright.config.ts'],
  ] as const) {
    const project = join(workspace, name)
    assert.deepEqual(JSON.parse(contents(project, '.qa-automation-project.json')), {
      schema: 1,
      name,
      profile,
      product: 'loja',
    })
    assert.match(
      contents(project, 'package.json'),
      /"check": "npm run lint && npm run typecheck && npm test"/,
    )
    assert.match(
      contents(project, 'tools/manifest.json'),
      new RegExp('"profile": "' + profile + '"'),
    )
    assert.match(contents(project, 'eslint.config.mjs'), /tools\/core\/eslint\.config\.mjs/)
    assert.match(contents(project, config), /QA_REHEARSAL/)
    assert.match(contents(project, config), /tools\/\.qa-toolkit\/test-results/)
    assert.match(contents(project, config), /labBaseUrl\(\)/)
    if (profile === 'api') {
      assert.match(contents(project, config), /'\.\/src\/suporte\/base-url\.ts'/)
      assert.match(contents(project, 'src/suporte/base-url.ts'), /origem HTTP\(S\) local/)
      assert.deepEqual(readdirSync(join(project, 'src')).sort(), ['clientes', 'suporte'])
    } else {
      assert.match(contents(project, config), /'\.\/src\/support\/base-url\.ts'/)
      assert.match(contents(project, 'src/support/base-url.ts'), /local HTTP\(S\) origin/)
      assert.deepEqual(readdirSync(join(project, 'src')).sort(), ['components', 'support'])
    }
    assert.deepEqual(readdirSync(join(project, 'tests')), ['.gitkeep'])
  }
  assert.throws(() => run('create', workspace, 'api', 'web-playwright', 'loja'), /EEXIST/)
  assert.throws(() => run('init', workspace), /EEXIST/)
  assert.doesNotMatch(contents(workspace, 'api-playwright/playwright.config.ts'), /browserName/)
})

test('generates named web cases with actions and scoped text comparisons for both runners', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web-playwright', 'loja')
  run('create', workspace, 'cypress', 'web-cypress', 'loja')
  for (const name of ['web-playwright', 'web-cypress']) {
    const rule = facts('frontend')
    const sources = rule.sources.map((source) => ({
      ...source,
      ref: source.ref + '\u2028continued',
    }))
    const result = generate(name, { ...rule, sources }, browser)
    assert.ok('path' in result && result.path && 'helper' in result && result.helper)
    const source = readFileSync(result.path, 'utf8')
    assert.match(source, /\[FRETE-01\]/)
    assert.match(source, /Rule: "C-01" revision "7"/)
    assert.match(source, /docs\/frete.md#limite\\u2028continued/)
    assert.doesNotMatch(source, /\u2028/)
    assert.match(source, /Grátis/)
    assert.doesNotMatch(source, /getByTestId\(|cy\.get\(/)
    if (name === 'web-cypress')
      assert.match(
        source,
        /comparison\.discard\(\)[\s\S]*expect\(visibleResults, 'One visible result element'\)\.to\.have\.length\(1\)[\s\S]*const observed = field\?\.innerText/,
      )
    assert.match(source, /target: "frete-resultado", field: "text"/)
    assert.equal(importedHelper(result.path, 'prepareResult'), result.helper)
    assert.match(readFileSync(result.helper, 'utf8'), /frete-resultado/)
    assert.match(
      source,
      name === 'web-playwright'
        ? /await expect\.poll[\s\S]*?comparison.observe\(observed\)[\s\S]*?\.toBe\(expected\)/
        : /comparison.observe\(observed\)[\s\S]*?\.to.equal\(expected\)/,
    )
  }
})

const quoteRequests = [
  { method: 'GET', path: '/cotacao?total=200', status: 200 },
  { method: 'POST', path: '/cotacao', status: 201, data: { subtotal: 200 } },
]

test('generates API scenarios with exact typed fields and a separate HTTP prerequisite', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  asExistingEnglishSuite(join(workspace, 'api-playwright'))
  for (const request of quoteRequests) {
    const result = generate(
      'api-playwright',
      { ...facts('backend', 0), id: 'FRETE-' + request.method },
      { ...spec, behavior: request.method.toLowerCase(), request },
    )
    assert.ok('path' in result && result.path && 'helper' in result && result.helper)
    const source = readFileSync(result.path, 'utf8')
    assert.match(source, /expect\(response.status\(\)/)
    assert.match(source, /const expected = 0/)
    assert.equal(importedHelper(result.path, 'sendRequest'), result.helper)
    assert.equal(
      importedHelper(result.path, 'responseField'),
      join(workspace, 'api-playwright', 'src', 'clients', 'response-field.ts'),
    )
    const client = readFileSync(result.helper, 'utf8')
    assert.match(client, /maxRedirects: 0/)
    assert.match(
      source,
      /const observed = responseField\(body, \["shipping","items","0","cost"\]\)[\s\S]*?comparison.observe\(observed\)[\s\S]*?expect\(observed, comparison.label\)\.toBe\(expected\)/,
    )
    if (request.method === 'POST') assert.match(client, /content-type.*application\/json/)
  }
})

test('generates Portuguese API scenarios with the same typed comparison in a new suite', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  for (const request of quoteRequests) {
    const result = generate(
      'api-playwright',
      { ...facts('backend', 0), id: 'FRETE-' + request.method },
      { ...spec, behavior: request.method.toLowerCase(), request },
    )
    assert.ok('path' in result && result.path && 'helper' in result && result.helper)
    const source = readFileSync(result.path, 'utf8')
    assert.match(source, /^\/\/ Escopo: Cotação para carrinho/)
    assert.match(source, /\/\/ Regra: C-01, revisão 7\n\/\/ Fonte: docs\/frete\.md#limite\n/)
    assert.match(source, /expect\(resposta.status\(\)/)
    assert.match(source, /const esperado = 0/)
    assert.equal(importedHelper(result.path, 'enviarRequisicao'), result.helper)
    assert.equal(
      importedHelper(result.path, 'campoDaResposta'),
      join(workspace, 'api-playwright', 'src', 'suporte', 'campo-da-resposta.ts'),
    )
    const client = readFileSync(result.helper, 'utf8')
    assert.match(client, /maxRedirects: 0/)
    assert.match(
      source,
      /const observado = campoDaResposta\(corpo, \["shipping","items","0","cost"\]\)[\s\S]*?comparacao.observe\(observado\)[\s\S]*?expect\(observado, comparacao.label\)\.toBe\(esperado\)/,
    )
    if (request.method === 'POST') assert.match(client, /content-type.*application\/json/)
  }
})

test('a generated API case compares a present null and keeps an absent field undefined', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  asExistingEnglishSuite(join(workspace, 'api-playwright'))
  const testCase = generate('api-playwright', facts('backend', null), {
    ...spec,
    request: { method: 'GET', path: '/cotacao', status: 200 },
  })
  assert.ok('path' in testCase && testCase.path)
  const source = readFileSync(testCase.path, 'utf8')
  assert.match(source, /const expected = null\b/u)
  assert.match(source, /expect\(observed, comparison.label\)\.toBe\(expected\)/u)
  const runner = `
    import { strictEqual } from 'node:assert'
    import { responseField } from './src/clients/response-field.ts'
    const path = ['shipping', 'cost']
    strictEqual(responseField({ shipping: { cost: null } }, path), null)
    strictEqual(responseField({ shipping: {} }, path), undefined)
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: join(workspace, 'api-playwright'),
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
})

test('a Portuguese API case compares a present null and keeps an absent field undefined', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  const testCase = generate('api-playwright', facts('backend', null), {
    ...spec,
    request: { method: 'GET', path: '/cotacao', status: 200 },
  })
  assert.ok('path' in testCase && testCase.path)
  const source = readFileSync(testCase.path, 'utf8')
  assert.match(source, /const esperado = null\b/u)
  assert.match(source, /expect\(observado, comparacao.label\)\.toBe\(esperado\)/u)
  const runner = `
    import { strictEqual } from 'node:assert'
    import { campoDaResposta } from './src/suporte/campo-da-resposta.ts'
    const caminho = ['shipping', 'cost']
    strictEqual(campoDaResposta({ shipping: { cost: null } }, caminho), null)
    strictEqual(campoDaResposta({ shipping: {} }, caminho), undefined)
    strictEqual(campoDaResposta({ shipping: {} }, ['shipping', 'toString']), undefined)
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: join(workspace, 'api-playwright'),
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
})

test('preserves bracketed title literals and reserves the final case ID for approved facts', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web', 'loja')
  const rule = facts('frontend', '[P4]')
  for (const title of [
    'Shows the shipping code [FRETE-01]',
    'Shows the shipping code [manual:1] ',
    'Shows the shipping code[manual-1]',
    '[manual-1]',
    'Shows the shipping code [FRETE-01] [manual-1]',
  ]) {
    assert.throws(
      () => generate('web', rule, { ...browser, title }),
      /Case ID is added to the title automatically/,
      title,
    )
  }
  assert.deepEqual(readdirSync(join(workspace, 'web', 'tests')), ['.gitkeep'])

  for (const [id, behavior, title] of [
    [rule.id, 'code-without-spaces', 'Exibe [P4] para o código sem espaços'],
    ['FRETE-02', 'code-with-spaces', 'O código com espaços nas bordas exibe "[P4]"'],
  ] as const) {
    const result = generate('web', { ...rule, id }, { ...browser, behavior, title })
    assert.ok('path' in result && result.path)
    assert.ok(readFileSync(result.path, 'utf8').includes(JSON.stringify(title + ' [' + id + ']')))
  }
})

test('prepares API state in order and compares the final GET effect in the spec', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  run('create', workspace, 'api', 'api-portugues', 'loja')
  asExistingEnglishSuite(join(workspace, 'api-playwright'))
  const flow = {
    ...spec,
    setup: [
      { method: 'PATCH', path: '/item', status: 204, data: { subtotal: 200 } },
      { method: 'PUT', path: '/events', status: 202, data: { id: 'synthetic-1' } },
      { method: 'PUT', path: '/events', status: 200, data: { id: 'synthetic-1' } },
    ],
    request: { method: 'GET', path: '/cotacao', status: 200 },
  }
  const result = generate('api-playwright', facts('backend', 0), flow)
  assert.ok('path' in result && result.path && 'helper' in result && result.helper)
  const client = readFileSync(result.helper, 'utf8')
  const source = readFileSync(result.path, 'utf8')
  assert.match(
    client,
    /await request\.patch[\s\S]*status\(\) !== 204[\s\S]*await request\.put[\s\S]*status\(\) !== 202[\s\S]*await request\.put[\s\S]*status\(\) !== 200[\s\S]*return request\.get/,
  )
  assert.match(source, /const expected = 0/)
  assert.match(
    source,
    /responseField\(body[\s\S]*?expect\(observed, comparison.label\)\.toBe\(expected\)/,
  )
  assert.doesNotMatch(source, /request\.(patch|put|get)\(/)
  const portuguese = generate('api-portugues', facts('backend', 0), flow)
  assert.ok('path' in portuguese && portuguese.path && portuguese.helper)
  const cliente = readFileSync(portuguese.helper, 'utf8')
  const caso = readFileSync(portuguese.path, 'utf8')
  assert.match(
    cliente,
    /await request\.patch[\s\S]*status\(\) !== 204[\s\S]*await request\.put[\s\S]*status\(\) !== 202[\s\S]*await request\.put[\s\S]*status\(\) !== 200[\s\S]*return request\.get/,
  )
  assert.match(caso, /const esperado = 0/)
  assert.match(
    caso,
    /campoDaResposta\(corpo[\s\S]*?expect\(observado, comparacao.label\)\.toBe\(esperado\)/,
  )
  assert.doesNotMatch(caso, /request\.(patch|put|get)\(/)
  assert.throws(
    () =>
      generate('api-playwright', facts('backend', 0), {
        ...flow,
        setup: [{ method: 'DELETE', path: '/item', status: 204 }],
      }),
    /GET, POST, PATCH or PUT/,
  )
})

test('keeps cases pending for missing approval and refuses foreign, unsafe or duplicate inputs', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web', 'loja')
  const tests = join(workspace, 'web', 'tests')
  const rule = facts('frontend')
  assert.equal(
    'clarify',
    Reflect.get(generate('web', { ...rule, sources: [] }, browser), 'decision'),
  )
  assert.equal(
    Reflect.get(generate('web', { ...rule, gaps: ['observation'] }, browser), 'decision'),
    'blocked',
  )
  assert.throws(() => generate('web', { ...rule, product: 'other' }, browser), /different product/)
  assert.throws(() => generate('web', facts('backend'), browser), /different layer/)
  assert.throws(
    () => generate('web', rule, { ...browser, expected: 'altered' }),
    /Unexpected script field/,
  )
  assert.throws(
    () => generate('web', rule, { ...browser, assertion: 'another-element' }),
    /Unexpected script field/,
  )
  assert.throws(
    () => generate('web', rule, { ...browser, domain: '../web' }),
    /safe lowercase slug/,
  )
  assert.throws(
    () =>
      generate('web', rule, { ...browser, actions: [{ action: 'visit', path: '//example.test' }] }),
    /origin-relative/,
  )
  assert.throws(
    () => generate('web', { ...rule, subject: '#any-css' }, browser),
    /literal data-testid/,
  )
  assert.deepEqual(readdirSync(tests), ['.gitkeep'])
  const result = generate('web', rule, browser)
  assert.ok('path' in result && result.path && 'helper' in result && result.helper)
  const source = readFileSync(result.path, 'utf8')
  assert.throws(
    () => generate('web', rule, { ...browser, behavior: 'another' }),
    /Case ID already exists/,
  )
  assert.throws(
    () =>
      generate(
        'web',
        { ...rule, id: rule.id.toLowerCase() },
        { ...browser, behavior: 'other-domain' },
      ),
    /Case ID already exists/,
  )
  assert.throws(() => generate('web', { ...rule, id: 'FRETE-02' }, browser), /Spec already exists/)
  assert.equal(readFileSync(result.path, 'utf8'), source)
})

test('rejects undeclared workspace and repository paths, and refuses linked test directories', (context) => {
  const { directory, run, workspace, generate } = environment(context)
  const product = join(directory, 'product')
  mkdirSync(join(product, '.git'), { recursive: true })
  assert.throws(() => run('init', join(product, 'automation')), /outside repositories/)
  assert.throws(() => run('create', workspace, 'playwright', 'web', 'loja'), /ENOENT/)
  assert.throws(() => run('init', 'relative-path'), /absolute local/)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web', 'loja')
  symlinkSync(product, join(workspace, 'web', 'tests', spec.domain), 'junction')
  assert.throws(() => generate('web', facts('frontend'), browser), /real directory/)
  assert.equal(existsSync(join(product, spec.behavior + '.spec.ts')), false)
})

test('writes only opt-in attempts and emits a Doctor-compatible terminal comparison', (context) => {
  const { run, workspace } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api', 'loja')
  const project = join(workspace, 'api')
  const scope = {
    organization: 'qa',
    product: 'loja',
    environment: 'lab',
    project: 'api',
    profile: 'api',
    testRevision: 'smoke-1',
  }
  const delivery = 'correct-build'
  const subject = { stage: 'api', target: 'response', field: 'shipping.cost' }
  const runner = `
    import { captureContext, publish } from './src/suporte/comparison-writer.ts'
    const capture = captureContext()
    if (capture) {
      const check = { caseId: 'FRETE-01', product: 'loja', subject: ${JSON.stringify(subject)}, expected: 0, repeat: 1 }
      publish(capture, { ...check, retry: 0, outcome: 'passed', actual: 0 })
      publish(capture, { ...check, retry: 1, outcome: 'failed', actual: 15 })
      publish(capture, { ...check, retry: 2, outcome: 'interrupted', actual: 0 })
      publish(capture, { ...check, retry: 3, outcome: 'failed', actual: undefined })
      publish(capture, { ...check, retry: 4, outcome: 'failed', actual: { hidden: 'irrelevant' } })
    }
  `
  const disabledEnv = { ...process.env }
  delete disabledEnv.QA_CAPTURE
  const execute = (env: NodeJS.ProcessEnv) =>
    spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
      cwd: project,
      encoding: 'utf8',
      env,
    })
  const off = execute(disabledEnv)
  const location = join(project, 'qa-evidence')
  assert.equal(off.status, 0, off.stderr)
  assert.equal(existsSync(location), false)

  const enabledEnv = {
    ...disabledEnv,
    QA_CAPTURE: 'comparison',
    QA_ORGANIZATION: scope.organization,
    QA_ENVIRONMENT: scope.environment,
    QA_TEST_REVISION: scope.testRevision,
    QA_DELIVERY: delivery,
    QA_RUN: 'run-01',
  }
  const on = execute(enabledEnv)
  assert.equal(on.status, 0, on.stderr)
  const traces = readdirSync(location).map((path) => JSON.parse(contents(location, path)))
  const expected = [0, 1, 2, 3, 4].map((retry) => ({
    caseId: 'FRETE-01',
    run: 'run-01',
    repeat: 1,
    retry,
  }))
  const batch = { scope, delivery, expected, traces }
  const input: unknown = {
    schema: 1,
    reference: { source: 'contract', revision: '1' },
    effect: { subject, expected: 0 },
    baseline: batch,
    contrast: batch,
  }
  requireDoctorInput(input)
  const ordered = input.baseline.traces.toSorted(
    (first, second) => first.attempt.retry - second.attempt.retry,
  )
  assert.deepEqual(
    ordered.map((trace) => trace.attempt),
    expected,
  )
  assert.deepEqual(
    ordered.map((trace) => trace.terminal.kind),
    ['passed', 'failed', 'interrupted', 'failed', 'interrupted'],
  )
  assert.deepEqual(
    ordered.map((trace) =>
      evaluateTrace(trace)?.comparisons.map((row) => [row.outcome, row.actual.value]),
    ),
    [[['match', 0]], [['mismatch', 15]], [], [['mismatch', { kind: 'missing' }]], []],
  )
  assert.match(execute(enabledEnv).stderr, /EEXIST/)
})
test('can still generate cases in older automation projects without capture support', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'playwright', 'web', 'loja')
  unlinkSync(join(workspace, 'web', 'src', 'support', 'comparison-writer.ts'))
  const generated = generate('web', facts('frontend'), browser)
  assert.ok('path' in generated && generated.path && 'helper' in generated && generated.helper)
  assert.equal(importedHelper(generated.path, 'prepareResult'), generated.helper)
  const text = readFileSync(generated.path, 'utf8')
  assert.match(text, /await expect\.poll[\s\S]*observed === beforeClick[\s\S]*\.toBe\("Grátis"\)/)
  assert.doesNotMatch(text, /comparison-playwright/)

  const reading = generate(
    'web',
    { ...facts('frontend'), id: 'FRETE-02' },
    { ...browser, behavior: 'mostrar-frete', actions: [browser.actions[0]] },
  )
  assert.ok('path' in reading && reading.path)
  const readOnlyText = readFileSync(reading.path, 'utf8')
  assert.match(readOnlyText, /await expect\.poll[\s\S]*allInnerTexts\(\)[\s\S]*\.toBe\("Grátis"\)/)
  assert.doesNotMatch(readOnlyText, /beforeClick|comparison-playwright/)

  run('create', workspace, 'api', 'legacy-api', 'loja')
  asExistingEnglishSuite(join(workspace, 'legacy-api'))
  unlinkSync(join(workspace, 'legacy-api', 'src', 'support', 'comparison-writer.ts'))
  const api = generate('legacy-api', facts('backend', 0), {
    ...spec,
    request: { method: 'GET', path: '/cotacao', status: 200 },
  })
  assert.ok('path' in api && api.path && 'helper' in api && api.helper)
  assert.equal(importedHelper(api.path, 'sendRequest'), api.helper)
  assert.equal(
    importedHelper(api.path, 'responseField'),
    join(workspace, 'legacy-api', 'src', 'clients', 'response-field.ts'),
  )
  assert.doesNotMatch(readFileSync(api.path, 'utf8'), /comparison-playwright/)
})

test('keeps generating English cases into the folders an existing API suite already uses', (context) => {
  const { run, workspace, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'existing', 'loja')
  const project = join(workspace, 'existing')
  assert.deepEqual(asExistingEnglishSuite(project), ['clients', 'support'])
  const result = generate('existing', facts('backend', 0), {
    ...spec,
    request: { method: 'GET', path: '/cotacao', status: 200 },
  })
  assert.ok('path' in result && result.path && 'helper' in result && result.helper)
  assert.equal(importedHelper(result.path, 'sendRequest'), result.helper)
  assert.equal(result.helper, join(project, 'src', 'clients', spec.domain, spec.behavior + '.ts'))
  assert.equal(
    importedHelper(result.path, 'playwrightComparison'),
    join(project, 'src', 'support', 'comparison-playwright.ts'),
  )
  const source = readFileSync(result.path, 'utf8')
  assert.match(source, /^\/\/ Scope: /)
  assert.match(source, /const expected = 0/)
  assert.doesNotMatch(source, /esperado|suporte|clientes/)
  assert.deepEqual(readdirSync(join(project, 'src')).sort(), ['clients', 'support'])
})

test('a pinned control protects the generator before any spec or helper is written', (context) => {
  const { workspace, run, save } = environment(context)
  const token = 'qa1-' + 'd'.repeat(64)
  run('init', workspace)
  assert.throws(
    () => run('create', workspace, 'playwright', 'web', 'loja', 'build-1'),
    /controlToken/,
  )
  assert.ok(!existsSync(join(workspace, 'web')))
  run('create', workspace, 'playwright', 'web', 'loja', token)
  const parameters = [workspace, 'web', 'facts.json', 'script.json']
  save('facts.json', facts('frontend'))
  save('script.json', browser)
  const view = run('preview', ...parameters)
  assert.ok('probe' in view)
  const { subject } = view.probe
  assert.doesNotMatch(JSON.stringify(view), /Grátis|expected|title|scope|limit|suite/)
  const beforeClick = { stage: 'ui', target: 'frete-resultado', field: 'textBeforeClick' }
  assert.deepEqual(view.probe.operation, { actions: browser.actions, beforeClick })
  assert.equal(view.probe.delivery, token)
  assert.equal(view.probe.testRevision, view.scenarioToken)
  const attempt = { caseId: view.probe.caseId, run: 'control-01', repeat: 0, retry: 0 }
  const scope = {
    organization: 'qa',
    environment: 'local',
    product: 'loja',
    project: 'web',
    profile: 'playwright',
    testRevision: view.scenarioToken,
  }
  function prepare(value: string, prior?: string | null) {
    const events = [
      ...(prior === undefined
        ? []
        : [{ kind: 'observation', sequence: 1, subject: beforeClick, value: prior }]),
      {
        kind: 'observation',
        sequence: prior === undefined ? 1 : 2,
        subject,
        value,
      },
    ]
    const trace = { scope, attempt, delivery: token, events, terminal: { kind: 'passed' } }
    save('control.json', { scope, delivery: token, expected: [attempt], traces: [trace] })
  }
  const generate = () => run('generate', ...parameters, 'control.json')
  assert.partialDeepStrictEqual(run('generate', ...parameters), {
    decision: 'blocked',
    reason: 'control-required',
  })
  prepare('Grátis')
  assert.partialDeepStrictEqual(generate(), {
    decision: 'blocked',
    reason: 'control-click-effect-unconfirmed',
  })
  prepare('Grátis', 'Grátis')
  assert.partialDeepStrictEqual(generate(), {
    decision: 'blocked',
    reason: 'control-click-effect-unconfirmed',
  })
  prepare('R$ 10', null)
  assert.partialDeepStrictEqual(generate(), {
    decision: 'investigate',
    reason: 'control-contradicts-rule',
  })
  prepare('Grátis', null)
  const visitOnly = [browser.actions[0]]
  save('script.json', { ...browser, actions: visitOnly })
  const reading = run('preview', ...parameters)
  assert.ok('probe' in reading)
  assert.deepEqual(reading.probe.operation, { actions: visitOnly })
  assert.partialDeepStrictEqual(generate(), {
    decision: 'blocked',
    reason: 'control-scenario-mismatch',
  })
  for (const path of ['tests', 'src/components'])
    assert.deepEqual(readdirSync(join(workspace, 'web', path)), ['.gitkeep'])
  save('script.json', browser)
  const accepted = generate()
  assert.partialDeepStrictEqual(accepted, {
    decision: 'automate',
    draft: true,
    control: {
      reason: 'control-matches-rule',
      controlToken: token,
      scopeVerification: 'token-only',
    },
  })
  assert.ok('path' in accepted && existsSync(accepted.path))
})

test('an unpinned suite cannot select the control from a measurement', (context) => {
  const { workspace, run, save } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'checkout', 'loja')
  const parameters = [workspace, 'checkout', 'facts.json', 'script.json']
  save('facts.json', facts('backend', 0))
  const request = { method: 'GET', path: '/cotacao', status: 200 }
  save('script.json', { ...spec, request })
  const preview = run('preview', ...parameters)
  assert.ok('probe' in preview)
  assert.deepEqual(preview.probe.operation, { setup: [], request })
  assert.equal(preview.probe.subject.field, 'shipping.items.0.cost')
  assert.throws(() => run('generate', ...parameters, 'missing.json'), /controlToken/)
  assert.partialDeepStrictEqual(run('generate', ...parameters), {
    draft: true,
    control: { reason: 'no-pinned-control' },
  })
})

test('a reviewed project checks a business example even when the wrong deployment agrees', (context) => {
  const { workspace, run, save } = environment(context)
  const token = 'qa1-' + 'd'.repeat(64)
  run('init', workspace)
  const create = ['create', workspace, 'api', 'api-suite', 'loja', token]
  assert.throws(() => run(...create, 'unchecked'))
  run(...create, 'reviewed')
  const params = [workspace, 'api-suite', 'facts.json', 'script.json']
  save('script.json', { ...spec, request: { method: 'GET', path: '/cotacao', status: 200 } })
  save('facts.json', facts('backend', 10))
  const view = run('preview', ...params)
  assert.ok('probe' in view)
  const {
    scenarioToken,
    probe: { caseId, subject, product, project, profile },
  } = view
  const attempt = { caseId, run: 'first', repeat: 0, retry: 0 }
  const scope = {
    organization: 'qa',
    environment: 'lab',
    product,
    project,
    profile,
    testRevision: scenarioToken,
  }
  const capture = (value: number) => {
    const events = [{ kind: 'observation', sequence: 1, subject, value }]
    save('batch.json', {
      scope,
      delivery: token,
      expected: [attempt],
      traces: [{ scope, attempt, delivery: token, events, terminal: { kind: 'passed' } }],
    })
  }
  const emit = () => run('generate', ...params, 'batch.json')
  capture(10)
  assert.partialDeepStrictEqual(emit(), { decision: 'blocked', reason: 'acceptance-required' })
  const dir = join(workspace, project, 'docs', 'acceptance')
  mkdirSync(dir, { recursive: true })
  const acceptanceFile = join(dir, scenarioToken + '.json')
  writeFileSync(acceptanceFile, '{"reviewer": "private synthetic receipt", "expected":')
  assert.deepEqual(emit(), {
    project: join(workspace, project),
    id: caseId,
    decision: 'blocked',
    reason: 'invalid-acceptance',
    acceptanceIssue: { category: 'invalid-content', artifact: 'original' },
  })
  assert.deepEqual(readdirSync(join(workspace, project, 'tests')), ['.gitkeep'])
  writeFileSync(
    acceptanceFile,
    JSON.stringify({
      schema: 1,
      scenarioToken,
      reviewer: 'responsavel-regra',
      source: 'docs/frete.md#limite',
      revision: '7',
      expected: 0,
    }),
  )
  assert.partialDeepStrictEqual(emit(), { decision: 'clarify', reason: 'acceptance-disagrees' })
  save('facts.json', facts('backend', 0))
  assert.partialDeepStrictEqual(emit(), {
    decision: 'investigate',
    reason: 'control-contradicts-rule',
  })
  assert.deepEqual(readdirSync(join(workspace, project, 'tests')), ['.gitkeep'])
  capture(0)
  const generated = emit()
  assert.ok('control' in generated && 'acceptanceHash' in generated.control)
  assert.match(String(generated.control.acceptanceHash), /^[0-9a-f]{64}$/)
  assert.equal(generated.decision, 'automate')
})

test('a clarified case must keep its own control and independent acceptance', (context) => {
  const { workspace, run, save } = environment(context)
  const delivery = 'qa1-' + 'e'.repeat(64)
  run('init', workspace)
  run('create', workspace, 'playwright', 'ordinary', 'loja')
  run('create', workspace, 'playwright', 'measured', 'loja', delivery)
  run('create', workspace, 'playwright', 'rechecked', 'loja', delivery, 'reviewed')
  const generate = (suite = 'rechecked') =>
    run('generate', workspace, suite, 'facts.json', 'script.json')
  const preview = () => run('preview', workspace, 'rechecked', 'facts.json', 'script.json')
  const original = { ...facts('frontend'), gaps: ['precondition'] }
  const questions = { precondition: 'Which plan is active for this cart?' }
  save('facts.json', { ...original, followUp: { questions } })
  const initial = generate()
  assert.ok('followUp' in initial && initial.followUp)
  assert.equal(initial.decision, 'clarify')
  save('script.json', browser)
  const clarify = (answer: string, reviewer = 'second-check', capture?: string) => {
    const reply = {
      requestToken: initial.followUp.requestToken,
      answers: { precondition: answer },
      ref: 'docs/plan.md#type',
      status: 'approved',
      revision: '7',
      reviewer: 'owner',
    }
    const measurement = capture && {
      requestToken: reply.requestToken,
      observed: 'Grátis',
      ref: capture,
      revision: '7',
    }
    const followUp = { questions, reply, ...(measurement && { measurement }) }
    save('facts.json', { ...original, followUp })
    const pending = preview()
    assert.ok('followUp' in pending && pending.followUp?.replyToken)
    const ruling = {
      replyToken: pending.followUp.replyToken,
      kind: 'decision',
      ref: 'docs/limits.md#check',
      revision: '7',
      reviewer,
      status: 'approved',
      expected: 'Grátis',
    }
    save('facts.json', { ...original, followUp: { ...followUp, ruling } })
    const request = preview()
    assert.ok('probe' in request)
    assert.doesNotMatch(JSON.stringify(request.probe), /Grátis|precondition|Which plan|owner/)
    return request.scenarioToken
  }
  const first = clarify('Quarterly')
  for (const name of ['ordinary', 'measured']) {
    assert.partialDeepStrictEqual(generate(name), {
      decision: 'blocked',
      reason: 'reviewed-project-required',
    })
    assert.deepEqual(readdirSync(join(workspace, name, 'tests')), ['.gitkeep'])
  }
  assert.partialDeepStrictEqual(generate(), { decision: 'blocked', reason: 'control-required' })
  assert.notEqual(first, clarify('Monthly'))
  const revised = clarify('Quarterly', 'other-reviewer')
  assert.notEqual(first, revised)
  const additional = clarify('Quarterly', 'other-reviewer', 'captures/second.json')
  assert.notEqual(revised, additional)
  assert.notEqual(additional, clarify('Quarterly', 'other-reviewer', 'captures/third.json'))
  assert.equal(revised, clarify('Quarterly', 'other-reviewer'))
  assert.deepEqual(readdirSync(join(workspace, 'rechecked', 'tests')), ['.gitkeep'])
  const request = preview()
  assert.ok('probe' in request)
  const { subject, project, profile, product, caseId, operation } = request.probe
  assert.ok('beforeClick' in operation && operation.beforeClick)
  const scope = {
    organization: 'qa',
    environment: 'lab',
    project,
    profile,
    product,
    testRevision: revised,
  }
  const attempt = { caseId, run: 'new-control', repeat: 0, retry: 0 }
  const events = [
    { kind: 'observation', sequence: 1, subject: operation.beforeClick, value: null },
    { kind: 'observation', sequence: 2, subject, value: 'Grátis' },
  ]
  save('proof.json', {
    scope,
    delivery,
    expected: [attempt],
    traces: [{ scope, delivery, attempt, events, terminal: { kind: 'passed' } }],
  })
  const acceptance = join(workspace, project, 'docs', 'acceptance')
  mkdirSync(acceptance, { recursive: true })
  writeFileSync(
    join(acceptance, revised + '.json'),
    JSON.stringify({
      schema: 1,
      scenarioToken: revised,
      source: 'docs/frete.md#limite',
      revision: '7',
      reviewer: 'independent',
      expected: 'Grátis',
    }),
  )
  const written = run('generate', workspace, project, 'facts.json', 'script.json', 'proof.json')
  assert.ok('path' in written && written.resolutionToken && written.rulingToken)
  const specText = readFileSync(written.path, 'utf8')
  assert.ok(specText.includes('// Clarification: ' + written.resolutionToken))
  assert.ok(specText.includes('// Ruling: ' + written.rulingToken))
  assert.match(specText, /Grátis/)
  assert.doesNotMatch(specText, /Which plan|Quarterly|other-reviewer/)
})

test('a pending question never discloses the content of another product or layer', (context) => {
  const { workspace, run, save } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-project', 'loja')
  const followUp = { questions: { input: 'Which cart received the discount?' } }
  for (const other of [facts('frontend'), { ...facts('backend', 0), product: 'other' }]) {
    save('facts.json', { ...other, gaps: ['input'], followUp })
    for (const action of ['generate', 'preview']) {
      assert.throws(
        () => run(action, workspace, 'api-project', 'facts.json', 'script.json'),
        /different (product|layer)/,
      )
    }
  }
})

test('a reviewed readback is scoped to one record and supported projects', (context) => {
  const { workspace, run, save } = environment(context)
  const token = 'qa1-' + 'a'.repeat(64)
  run('init', workspace)
  run('create', workspace, 'api', 'plain', 'loja', token)
  run('create', workspace, 'api', 'verified', 'loja', token, 'reviewed')
  const path = '/orders/item-8'
  const readback = { resource: path, initial: 12 }
  save('facts.json', { ...facts('backend', 0), readback })
  const params = [workspace, 'verified', 'facts.json', 'script.json']
  const write = { method: 'PATCH', path, status: 204, data: { waiveFee: true } }
  const read = { method: 'GET', path, status: 200 }
  const preview = () => run('preview', ...params)
  assert.partialDeepStrictEqual(run('preview', workspace, 'plain', 'facts.json', 'script.json'), {
    decision: 'blocked',
    reason: 'reviewed-project-required',
  })
  for (const [setup, request] of [
    [[], read],
    [[write], write],
    [[{ ...write, status: 400 }], read],
    [[{ ...write, method: 'POST' }], read],
    [[write], { ...read, status: 404 }],
    [[{ ...write, path: '/orders/item-9' }], read],
    [[write], { ...read, path: '/orders/item-7' }],
    [[write, read], read],
  ]) {
    save('script.json', { ...spec, setup, request })
    for (const action of ['preview', 'generate'])
      assert.partialDeepStrictEqual(run(action, ...params), {
        decision: 'blocked',
        reason: 'readback-operation-mismatch',
      })
  }
  save('script.json', { ...spec, setup: [write], request: read })
  const valid = preview()
  assert.ok('probe' in valid)
  assert.deepEqual(valid.probe.subject, {
    stage: 'persistence',
    target: path,
    field: 'shipping.items.0.cost',
  })
  assert.deepEqual(valid.probe.operation, { setup: [write], request: read, readback })
  assert.equal(Object.hasOwn(valid.probe, 'expected'), false)
  assert.partialDeepStrictEqual(run('generate', ...params), { reason: 'control-required' })
  for (const part of ['playwright', 'writer', 'model']) {
    const support = join(workspace, 'verified', 'src/suporte/comparison-' + part + '.ts')
    const original = readFileSync(support)
    writeFileSync(support, '// v0')
    assert.partialDeepStrictEqual(preview(), { reason: 'readback-support-required' })
    writeFileSync(support, original)
  }
  assert.deepEqual(readdirSync(join(workspace, 'verified', 'tests')), ['.gitkeep'])
})

const deployment = {
  organization: 'museu',
  product: 'loja',
  environment: 'lab',
  version: '2',
  profile: 'standard',
  components: { ui: '1', api: '2' },
}

test('a manifest pins both environment and organization before any observation', (context) => {
  const { workspace, run, save } = environment(context)
  run('init', workspace)
  save('delivery.json', deployment)
  run('create', workspace, 'api', 'orders', 'loja', 'delivery.json')
  save('delivery.json', { ...deployment, environment: 'outro' })
  save('script.json', { ...spec, request: { method: 'GET', path: '/cotacao', status: 200 } })
  save('facts.json', facts('backend', 10))
  const params = [workspace, 'orders', 'facts.json', 'script.json']
  const view = run('preview', ...params)
  assert.ok('probe' in view)
  const { caseId, subject, product, project, profile, delivery } = view.probe
  assert.partialDeepStrictEqual(view.probe, {
    organization: 'museu',
    environment: 'lab',
    delivery: deliveryIdentity(deployment).token,
  })
  const attempt = { caseId, run: 'first', repeat: 0, retry: 0 }
  const emit = (organization: string, environment: string) => {
    const scope = {
      organization,
      environment,
      product,
      project,
      profile,
      testRevision: view.scenarioToken,
    }
    const events = [{ kind: 'observation', sequence: 1, subject, value: 10 }]
    save('batch.json', {
      scope,
      delivery,
      expected: [attempt],
      traces: [{ scope, attempt, delivery, events, terminal: { kind: 'passed' } }],
    })
    return run('generate', ...params, 'batch.json')
  }
  for (const rejected of [emit('museu', 'outro'), emit('outro', 'lab')]) {
    assert.partialDeepStrictEqual(rejected, {
      decision: 'blocked',
      reason: 'control-scope-mismatch',
    })
  }
  assert.deepEqual(readdirSync(join(workspace, project, 'tests')), ['.gitkeep'])
  assert.partialDeepStrictEqual(emit('museu', 'lab'), {
    decision: 'automate',
    control: { scopeVerification: 'manifest', controlToken: delivery },
  })
})

test('a control manifest is checked at creation and each time a reviewed suite opens', (context) => {
  const { root, workspace, run, save } = environment(context)
  run('init', workspace)
  const create = () =>
    run('create', workspace, 'api', 'orders', 'loja', 'delivery.json', 'reviewed')
  save('delivery.json', { ...deployment, product: 'outro' })
  assert.throws(create, /another product/)
  const base = join(workspace, 'orders')
  writeFileSync(
    join(root, 'delivery.json'),
    JSON.stringify(deployment).replace('{', '{"environment":"outro",'),
  )
  assert.throws(create, /Repeated automation JSON field/)
  assert.equal(existsSync(base), false)
  save('delivery.json', deployment)
  create()
  const file = '.qa-automation-project.json'
  const original = JSON.parse(contents(base, file)) as Record<string, unknown>
  const mutate = (patch: Record<string, unknown>) => {
    writeFileSync(join(base, file), JSON.stringify({ ...original, ...patch }))
    return run('preview', workspace, 'orders', 'missing.json', 'missing.json')
  }
  assert.throws(
    () => mutate({ controlDelivery: { ...deployment, version: '3' } }),
    /does not match/,
  )
  assert.throws(() => mutate({ controlDelivery: undefined }), /Incomplete control manifest/)
  assert.throws(() => mutate({ controlMode: undefined }), /Incomplete control manifest/)
  assert.throws(() => mutate({ controlToken: undefined }), /controlToken/)
})

test('the entity is an approved API precondition with its own field, never the expected business effect', (context) => {
  const { run, workspace, save } = environment(context)
  const base = facts('backend', 10)
  const entity = { field: 'shipping.items.0.id', value: 'sku-17' }
  run('init', workspace)
  run('create', workspace, 'api', 'unreviewed', 'loja')
  save('delivery.json', deployment)
  run('create', workspace, 'api', 'verified', 'loja', 'delivery.json', 'reviewed')
  const preview = (project = 'verified') =>
    run('preview', workspace, project, 'facts.json', 'script.json')
  save('script.json', { ...spec, request: { method: 'GET', path: '/cotacao', status: 200 } })
  for (const field of [
    base.subject,
    'shipping',
    'shipping.items.0.cost.value',
    '__proto__.id',
    'shipping..id',
  ]) {
    save('facts.json', { ...base, entity: { ...entity, field } })
    assert.throws(() => preview(), /entity field/i)
  }
  for (const value of [true, 1.5, '', null]) {
    save('facts.json', { ...base, entity: { ...entity, value } })
    assert.throws(() => preview())
  }
  save('facts.json', { ...base, entity })
  assert.partialDeepStrictEqual(preview('unreviewed'), {
    decision: 'blocked',
    reason: 'reviewed-project-required',
  })
  const view = preview()
  assert.ok('probe' in view)
  assert.partialDeepStrictEqual(view.probe.operation, {
    entity: { stage: 'api', target: 'response', field: entity.field },
  })
  assert.equal(JSON.stringify(view.probe).includes(entity.value), false)
  save('facts.json', { ...facts('frontend'), entity })
  assert.throws(() => preview(), /backend layer/)
})

test('a calculated expectation requires review even alongside an agreeing explicit example', (context) => {
  const { workspace, run, save } = environment(context)
  run('init', workspace)
  const token = 'qa1-' + 'a'.repeat(64)
  run('create', workspace, 'api', 'plain', 'loja')
  run('create', workspace, 'api', 'pinned', 'loja', token)
  run('create', workspace, 'api', 'checked', 'loja', token, 'reviewed')
  const base = facts('backend', 2700)
  const explicit = { ...base.sources[0], expectedOrigin: 'explicit' }
  const derived = { ...explicit, ref: 'docs/cotacao.md', expectedOrigin: 'derived' }
  const parameters = (name: string) => [workspace, name, 'facts.json', 'script.json']
  const use = (...sources: unknown[]) => save('facts.json', { ...base, sources })
  save('script.json', { ...spec, request: { method: 'GET', path: '/cotacao', status: 200 } })
  use(explicit)
  const direct = run('preview', ...parameters('checked'))
  assert.ok('probe' in direct)
  use(explicit, derived)
  for (const name of ['plain', 'pinned']) {
    for (const step of ['preview', 'generate']) {
      assert.partialDeepStrictEqual(run(step, ...parameters(name)), {
        decision: 'blocked',
        reason: 'reviewed-project-required',
      })
    }
    assert.deepEqual(readdirSync(join(workspace, name, 'tests')), ['.gitkeep'])
  }
  const inspected = run('preview', ...parameters('checked'))
  assert.ok('probe' in inspected)
  assert.notEqual(inspected.scenarioToken, direct.scenarioToken)
  assert.partialDeepStrictEqual(run('generate', ...parameters('checked'), 'batch.json'), {
    decision: 'blocked',
    reason: 'acceptance-required',
  })
  use({ ...derived, expectedOrigin: 'guess' })
  assert.throws(() => run('preview', ...parameters('checked')), /Expected one of/)
  for (const invalid of [
    { ...derived, kind: 'response' },
    { ...derived, expected: undefined },
  ]) {
    use(invalid)
    assert.throws(() => run('preview', ...parameters('checked')), /Expectation origin/)
  }
})

test('a failed spec write keeps its cause when helper cleanup also fails', (context) => {
  const { workspace, run, generate } = environment(context)
  run('init', workspace)
  run('create', workspace, 'api', 'api-playwright', 'loja')
  const project = join(workspace, 'api-playwright')
  const specFile = join(project, 'tests', spec.domain, spec.behavior + '.spec.ts')
  const helperFile = join(project, 'src', 'clientes', spec.domain, spec.behavior + '.ts')
  const writeFailure = new Error('Synthetic spec write failure')
  const rollbackFailure = new Error('Synthetic helper removal failure')
  const originalWrite = fs.writeFileSync
  const originalUnlink = fs.unlinkSync
  const failWrite = context.mock.method(
    fs,
    'writeFileSync',
    (
      file: PathOrFileDescriptor,
      data: string | NodeJS.ArrayBufferView,
      options?: WriteFileOptions,
    ) => {
      if (file === specFile) throw writeFailure
      originalWrite(file, data, options)
    },
  )
  syncBuiltinESMExports()
  try {
    const failRollback = context.mock.method(fs, 'unlinkSync', (file: PathLike) => {
      if (file === helperFile) throw rollbackFailure
      originalUnlink(file)
    })
    const script = { ...spec, request: { method: 'GET', path: '/cotacao', status: 200 } }
    syncBuiltinESMExports()
    try {
      assert.throws(
        () => generate('api-playwright', facts('backend', 0), script),
        (error: unknown) => {
          assert.ok(error instanceof AggregateError)
          assert.equal(error.message, writeFailure.message + ' (helper rollback failed)')
          assert.equal(error.cause, writeFailure)
          assert.deepEqual(error.errors, [writeFailure, rollbackFailure])
          return true
        },
      )
      assert.ok(existsSync(helperFile))
      assert.equal(existsSync(specFile), false)
      assert.equal(existsSync(join(project, '.qa-automation-writing')), false)
    } finally {
      failRollback.mock.restore()
      syncBuiltinESMExports()
    }
    unlinkSync(helperFile)
    assert.throws(
      () => generate('api-playwright', facts('backend', 0), script),
      (error: unknown) => error === writeFailure,
    )
    assert.equal(existsSync(helperFile), false)
    assert.equal(existsSync(specFile), false)
  } finally {
    failWrite.mock.restore()
    syncBuiltinESMExports()
  }
})
