import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { toolkitCommand } from '../../src/modules/automation/toolkit/index.js'
import type { Profile, Version } from '../../src/modules/automation/toolkit/release.js'
import { officialRelease, serialize } from '../../src/modules/automation/toolkit/release.js'

const MANIFEST = 'tools/manifest.json'
const CORE_LINT = 'tools/core/eslint.config.mjs'
const CORE_REPORT = 'tools/core/report.ts'
const CORE_SCHEMA = 'tools/core/report.schema.json'
const CAPTURE_MODEL = 'tools/core/api-capture-model.ts'
const STATE = 'tools/.qa-toolkit'

function fixture(context: TestContext, profile: Profile = 'api', version: Version = '1.0.0') {
  const temp = mkdtempSync(join(tmpdir(), 'qa-toolkit-'))
  const root = join(temp, 'suite')
  mkdirSync(root)
  context.after(() => rmSync(temp, { force: true, recursive: true }))
  function put(path: string, bytes: string | Buffer) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), bytes)
  }
  function get(path: string) {
    return readFileSync(join(root, path))
  }
  const local = {
    'tools/config/settings.json': '{"label":"local"}\r\n',
    'tools/custom/check.mjs': [
      "import assert from 'node:assert/strict'",
      "import { readFileSync } from 'node:fs'",
      "import { automationReport } from '../core/report.ts'",
      "const settings = JSON.parse(readFileSync(new URL('../config/settings.json', import.meta.url)))",
      "const attempts = [{id:settings.label,attempt:1,status:'failed'},{id:settings.label,attempt:2,status:'passed'}]",
      "const customizeLabel = (label, profile) => profile + ':' + label.toUpperCase()",
      'const report = automationReport(attempts, {label:settings.label, customizeLabel})',
      "assert.equal(report.label, report.profile + ':LOCAL')",
      'assert.deepEqual(report.attempts, attempts)',
    ].join('\n'),
    'tools/core/team-note': Buffer.from([0, 7, 255]),
    'tests/local.test.mjs': [
      "import assert from 'node:assert/strict'",
      "import { test } from 'node:test'",
      "import { automationReport } from '../tools/core/report.ts'",
      "test('runner: synthetic suite preserves its skipped case', () => {",
      "  const attempts = [{id:'optional',attempt:1,status:'skipped'}]",
      '  assert.deepEqual(automationReport(attempts).attempts, attempts)',
      '})',
    ].join('\r\n'),
    'test-results/results.json': '{"from":"previous-run"}\r\n',
    'package.json': '{"type":"module"}\r\n',
    'package-lock.json': '{"lockfileVersion":3}\r\n',
    'eslint.config.mjs':
      "import qaRules from './tools/core/eslint.config.mjs'\nexport default [...qaRules]",
    '.gitlab-ci.yml': '# local pipeline\r\n',
    '.git/HEAD': 'ref: refs/heads/ignored',
    'node_modules/local/cache': 'local dependencies',
  }
  const release = officialRelease(profile, version)
  const installed: Record<string, string> = {
    ...release.files,
    [MANIFEST]: serialize(release.manifest),
  }
  put(
    '.qa-automation-project.json',
    JSON.stringify({ schema: 1, name: 'suite', product: 'demo', profile }),
  )
  for (const [path, bytes] of Object.entries({ ...installed, ...local })) put(path, bytes)
  function command(operation: string, ...args: string[]) {
    return toolkitCommand(temp, [operation, '--project', root, ...args])
  }
  function stage(target: Version, tag: string = target) {
    const plan = join(temp, tag + '.json')
    const copy = join(temp, tag + '-copy')
    const preview = command('preview', '--version', target, '--plan', plan)
    return { preview, copy, artifact: ['--plan', plan, '--copy', copy] }
  }
  return { temp, root, local, installed, command, stage, put, get }
}

function checkFiles(root: string, files: Record<string, string | Buffer>) {
  for (const [path, bytes] of Object.entries(files))
    assert.deepEqual(readFileSync(join(root, path)), Buffer.from(bytes), path)
}

type Rehearsal = Extract<ReturnType<typeof toolkitCommand>, { status: 'rehearsed' }>

function collect(rehearsal: Rehearsal, pending = false) {
  const harness = join(rehearsal.copy, STATE, 'verify.mjs')
  writeFileSync(
    harness,
    [
      "import assert from 'node:assert/strict'",
      "import { readFileSync } from 'node:fs'",
      "import { createRequire } from 'node:module'",
      "import { test } from 'node:test'",
      "import lint from '../core/eslint.config.mjs'",
      "import { automationReport } from '../core/report.ts'",
      'const require = createRequire(' + JSON.stringify(import.meta.url) + ')',
      "const { Linter } = require('eslint')",
      "const Ajv = require('ajv')",
      "test('lint: shipped rule flags constant expressions only', () => {",
      "  const messages = new Linter().verify('const value = {} || fallback', lint)",
      "  assert.deepEqual(messages.map(({ruleId}) => ruleId), ['no-constant-binary-expression'])",
      "  assert.deepEqual(new Linter().verify('const value = actual || fallback', lint), [])",
      '})',
      "const report = automationReport([{id:'case',attempt:1,status:'passed'}])",
      "test('report: copy reports the promoted profile and version', () => {",
      '  assert.equal(report.toolkitVersion, ' + JSON.stringify(rehearsal.version) + ')',
      "  assert.deepEqual(report.attempts, [{id:'case',attempt:1,status:'passed'}])",
      '})',
      "test('extensions: configured local label and unchanged attempts', async () => {",
      "  await import('../custom/check.mjs')",
      '})',
      rehearsal.requiredChecks.includes('schema')
        ? [
            "test('schema: accepts the real report and rejects invalid attempts', () => {",
            "  const schema = JSON.parse(readFileSync('./tools/core/report.schema.json', 'utf8'))",
            '  const validate = new Ajv().compile(schema)',
            '  assert.equal(validate(report), true)',
            "  assert.equal(validate({...report, toolkitVersion:'1.1.0'}), false)",
            "  assert.equal(validate({...report, attempts:[{id:'case',attempt:0,status:'passed'}]}), false)",
            "  assert.equal(validate({...report, attempts:[{id:'case',attempt:1,status:'unknown'}]}), false)",
            '})',
          ].join('\n')
        : '',
      pending ? '' : "await import('../../tests/local.test.mjs')",
    ].join('\n'),
  )
  const result = spawnSync(
    process.execPath,
    ['--test', '--test-isolation=none', '--test-reporter=tap', harness],
    {
      cwd: rehearsal.copy,
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
      encoding: 'utf8',
    },
  )
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const evidence = result.stdout.replace(
    'TAP version 13\n',
    'TAP version 13\n# qa-rehearsal ' + rehearsal.reference.id + '\n',
  )
  assert.notEqual(evidence, result.stdout)
  const runner = pending
    ? { status: 'pending', reason: 'Public runner targets an external service' }
    : { status: 'passed' }
  return {
    evidence,
    approval: {
      schema: 1,
      reference: rehearsal.reference,
      evidence: {
        command: 'node --test --test-isolation=none --test-reporter=tap ' + harness,
        exitCode: result.status,
        sha256: digest(evidence),
      },
      runner,
    },
  }
}

function approve(rehearsal: Rehearsal, pending = false) {
  const { approval, evidence } = collect(rehearsal, pending)
  writeFileSync(rehearsal.evidence, evidence)
  writeFileSync(rehearsal.approval, JSON.stringify(approval))
  return approval
}

function rehearse(
  command: (operation: string, ...args: string[]) => ReturnType<typeof toolkitCommand>,
  artifact: string[],
) {
  const result = command('rehearse', ...artifact)
  assert.ok('approval' in result)
  assert.equal(result.status, 'rehearsed')
  return result
}
for (const profile of ['playwright', 'cypress', 'api'] as const) {
  test(
    'promotes two releases and preserves the customized ' + profile + ' suite byte for byte',
    (t) => {
      const { command, root, local, installed, stage, get } = fixture(t, profile)
      const first = stage('1.1.0')
      assert.equal(first.preview.status, 'ready')
      assert.ok('extraCore' in first.preview)
      assert.deepEqual(first.preview.extraCore, ['tools/core/team-note'])
      assert.throws(() => get(STATE + '/journal.json'), { code: 'ENOENT' })
      assert.throws(() => command('apply', ...first.artifact), /Rehearse this toolkit plan/)
      approve(rehearse(command, first.artifact))
      checkFiles(root, installed)
      assert.throws(() => readFileSync(join(first.copy, '.git/HEAD')), { code: 'ENOENT' })
      assert.throws(() => readFileSync(join(first.copy, 'node_modules/local/cache')), {
        code: 'ENOENT',
      })
      assert.equal(command('apply', ...first.artifact).status, 'applied')
      const journal = get(STATE + '/journal.json')
      assert.equal(command('apply', ...first.artifact).status, 'unchanged')
      assert.deepEqual(get(STATE + '/journal.json'), journal)
      const firstManifest = get(MANIFEST)

      const second = stage('1.2.0')
      approve(rehearse(command, second.artifact))
      writeFileSync(join(second.copy, STATE, 'results.json'), '{"from":"new-run"}\n')
      const extension = spawnSync(process.execPath, ['tools/custom/check.mjs'], {
        cwd: second.copy,
        encoding: 'utf8',
      })
      assert.equal(extension.status, 0, extension.stderr)
      assert.equal(command('apply', ...second.artifact).status, 'applied')
      assert.ok(get(CORE_SCHEMA).includes(Buffer.from('1.2.0')))
      assert.equal(command('apply', ...second.artifact).status, 'unchanged')
      checkFiles(root, local)

      assert.deepEqual(command('rollback'), { status: 'rolled-back', version: '1.1.0' })
      assert.deepEqual(get(MANIFEST), firstManifest)
      assert.throws(() => get(CORE_SCHEMA), { code: 'ENOENT' })
      assert.deepEqual(command('rollback'), { status: 'rolled-back', version: '1.0.0' })
      assert.equal(command('rollback').status, 'unchanged')
      checkFiles(root, { ...installed, ...local })
    },
  )
}

test('rejects edited, deleted and colliding core files in one preview', (t) => {
  const { root, command, put, get, installed } = fixture(t)
  put(CORE_LINT, '// local rule needed\n')
  put(CORE_SCHEMA, 'local file despite matching path\r\n')
  rmSync(join(root, CORE_REPORT))
  const result = command('preview', '--version', '1.2.0')
  assert.equal(result.status, 'blocked')
  assert.ok('decisions' in result)
  assert.deepEqual(
    result.decisions.filter(({ action }) => action === 'conflict').map(({ reason }) => reason),
    ['Official file edited locally', 'New path is occupied', 'Official file deleted locally'],
  )
  assert.deepEqual(get(MANIFEST), Buffer.from(installed[MANIFEST] ?? ''))
  assert.throws(() => get(STATE + '/journal.json'), { code: 'ENOENT' })
})

test('refuses to infer official ownership from file names or a forged manifest', (t) => {
  const { root, command, put, installed } = fixture(t)
  rmSync(join(root, MANIFEST))
  const unowned = command('preview', '--version', '1.1.0')
  assert.equal(unowned.status, 'blocked')
  assert.ok('preserved' in unowned && unowned.preserved.includes(CORE_REPORT))
  const manifest = (installed[MANIFEST] ?? '').replace(/"contract": 1/, '"contract": 2')
  put(MANIFEST, manifest)
  const incompatible = command('preview', '--version', '1.1.0')
  assert.ok('problems' in incompatible && incompatible.problems[0]?.includes('diverges'))
})

test('retains destination bytes already present in a managed file', (t) => {
  const { command, put, stage, get } = fixture(t)
  const first = stage('1.1.0')
  approve(rehearse(command, first.artifact))
  const targetReport = readFileSync(join(first.copy, CORE_REPORT))
  put(CORE_REPORT, targetReport)
  const second = stage('1.1.0', 'reviewed')
  assert.ok('decisions' in second.preview)
  assert.equal(second.preview.decisions.find(({ path }) => path === CORE_REPORT)?.action, 'keep')
  approve(rehearse(command, second.artifact))
  assert.equal(command('apply', ...second.artifact).status, 'applied')
  assert.equal(command('rollback').status, 'rolled-back')
  assert.deepEqual(get(CORE_REPORT), targetReport)
})

test('rejects a stale project or an edited rehearsal copy before writing', (t) => {
  const { command, put, stage, get } = fixture(t)
  const { copy, artifact } = stage('1.1.0')
  approve(rehearse(command, artifact))
  const local = 'tools/config/settings.json'
  const configured = get(local)
  put(local, '{"label":"updated concurrently"}\n')
  assert.throws(() => command('apply', ...artifact), /Stale toolkit preview/)
  put(local, configured)
  writeFileSync(join(copy, local), '{"label":"edited in rehearsal"}\n')
  assert.throws(() => command('apply', ...artifact), /inventoried file changed/)
  assert.throws(() => get(STATE + '/journal.json'), { code: 'ENOENT' })
})

test('blocks promotion with only the embedded rehearsal or a copied approval', (t) => {
  const { command, get, stage } = fixture(t)
  const first = stage('1.2.0', 'first')
  const second = stage('1.2.0', 'second')
  const original = rehearse(command, first.artifact)
  const current = rehearse(command, second.artifact)

  assert.throws(() => command('apply', ...second.artifact), /Missing rehearsal approval/)
  const receipt = join(current.copy, STATE, 'rehearsal.json')
  const reviewed = readFileSync(receipt)
  const { project, target, fingerprint } = current.reference
  writeFileSync(
    receipt,
    JSON.stringify({
      reference: { schema: 1, project, target, fingerprint },
      inputs: {},
    }),
  )
  assert.throws(() => command('apply', ...second.artifact), /Rehearse this toolkit plan/)
  writeFileSync(receipt, reviewed)

  const approval = approve(original)
  writeFileSync(current.evidence, readFileSync(original.evidence))
  writeFileSync(current.approval, JSON.stringify(approval))
  assert.throws(() => command('apply', ...second.artifact), /different plan or copy/)
  writeFileSync(current.approval, JSON.stringify({ ...approval, reference: current.reference }))
  assert.throws(() => command('apply', ...second.artifact), /evidence tied to this rehearsal/)
  assert.throws(() => get(STATE + '/journal.json'), { code: 'ENOENT' })
})

test('requires successful structured evidence for every compatibility control', (t) => {
  const { command, stage } = fixture(t)
  const { artifact } = stage('1.2.0')
  const result = rehearse(command, artifact)
  assert.deepEqual(result.requiredChecks, ['lint', 'report', 'schema', 'extensions'])
  assert.ok(result.checks.includes('report-schema'))
  const { approval, evidence } = collect(result)
  function save(text: string) {
    writeFileSync(result.evidence, text)
    writeFileSync(
      result.approval,
      JSON.stringify({
        ...approval,
        evidence: { ...approval.evidence, sha256: digest(text) },
      }),
    )
  }
  save(evidence.replace(/^(ok \d+ - )extensions: /mu, '$1lint: '))
  assert.throws(
    () => command('apply', ...artifact),
    /Missing successful project checks: extensions/,
  )
  save(evidence.replace(/ok (\d+) - schema:.*/u, 'not ok $1 - schema: denied'))
  assert.throws(() => command('apply', ...artifact), /project check failed/)
  save(evidence.replace(/(ok \d+ - schema:.*)/u, '$1 # SKIP not exercised'))
  assert.throws(() => command('apply', ...artifact), /project check failed/)
  save(evidence)
  writeFileSync(result.evidence, evidence + '# edited after review\n')
  assert.throws(() => command('apply', ...artifact), /SHA-256 differs/)
  save(evidence)
  assert.equal(command('apply', ...artifact).status, 'applied')
})

test('reports pending runner for an adopted suite and requires it for a generated suite', (t) => {
  const generated = fixture(t)
  const generatedStage = generated.stage('1.1.0')
  approve(rehearse(generated.command, generatedStage.artifact), true)
  assert.throws(
    () => generated.command('apply', ...generatedStage.artifact),
    /Missing runner evidence/,
  )

  const adopted = fixture(t)
  adopted.put(
    '.qa-automation-project.json',
    JSON.stringify({
      schema: 1,
      name: 'suite',
      product: 'demo',
      profile: 'api',
      adoption: { specRoot: 'tests' },
    }),
  )
  const adoptedStage = adopted.stage('1.1.0')
  const result = rehearse(adopted.command, adoptedStage.artifact)
  assert.equal(result.runnerRequired, false)
  approve(result, true)
  const applied = adopted.command('apply', ...adoptedStage.artifact)
  assert.equal(applied.status, 'applied')
  assert.ok('runner' in applied)
  assert.deepEqual(applied.runner, {
    status: 'pending',
    reason: 'Public runner targets an external service',
  })
})

test('rejects additions even under old allowed runner output prefixes', (t) => {
  const { command, stage, get } = fixture(t)
  const { copy, artifact } = stage('1.1.0')
  approve(rehearse(command, artifact))
  writeFileSync(join(copy, 'test-results/new-input.mjs'), '// may be loaded by the suite')
  assert.throws(
    () => command('apply', ...artifact),
    /inventoried file changed, appeared or disappeared/,
  )
  assert.throws(() => get(STATE + '/journal.json'), { code: 'ENOENT' })
})
test('blocks the whole rollback after a later edit to a changed path', (t) => {
  const { command, put, get, stage } = fixture(t)
  const { artifact } = stage('1.2.0')
  approve(rehearse(command, artifact))
  command('apply', ...artifact)
  put(CORE_REPORT, '// team change after update\r\n')
  const lint = get(CORE_LINT)
  const now = get(MANIFEST)
  assert.throws(() => command('rollback'), /reconcile before proceeding/)
  assert.deepEqual(get(CORE_LINT), lint)
  assert.deepEqual(get(MANIFEST), now)
  assert.deepEqual(get(CORE_REPORT), Buffer.from('// team change after update\r\n'))
})

test('rejects missing designation, artifact paths inside Git and linked project paths', (t) => {
  const { command, root, temp, put } = fixture(t)
  mkdirSync(join(temp, 'product', '.git'), { recursive: true })
  assert.throws(
    () => toolkitCommand(temp, ['preview', '--project', 'product', '--version', '1.1.0']),
    /requires .qa-automation-project.json/,
  )
  assert.throws(
    () => command('preview', '--version', '1.1.0', '--plan', join(temp, 'product', 'plan.json')),
    /outside repositories/,
  )
  assert.throws(
    () => command('preview', '--version', '1.1.0', '--plan', join(root, 'plan.json')),
    /outside the automation project/,
  )
  const ignored = join(temp, 'separate-product')
  mkdirSync(ignored)
  const projectSource = join(ignored, 'source.js')
  writeFileSync(projectSource, 'const important = 1\n')
  symlinkSync(ignored, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  put('tests/another.test.mjs', '// synthetic entry point')
  assert.throws(() => command('preview', '--version', '1.1.0'), /Linked toolkit path/)
  assert.equal(readFileSync(projectSource, 'utf8'), 'const important = 1\n')
})

function interruptedCommand(temp: string, args: string[]) {
  const entry = new URL('../../src/modules/automation/toolkit/index.ts', import.meta.url).href
  const script = [
    "import fs from 'node:fs'",
    "import { syncBuiltinESMExports } from 'node:module'",
    'const original = fs.renameSync',
    'fs.renameSync = (from, to) => {',
    "  if (to.endsWith('report.ts')) process.exit(77)",
    '  original(from, to)',
    '}',
    'syncBuiltinESMExports()',
    'const { toolkitCommand } = await import(' + JSON.stringify(entry) + ')',
    'toolkitCommand(' + JSON.stringify(temp) + ', ' + JSON.stringify(args) + ')',
  ].join('\n')
  return spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })
}

test('recovers writes after the real updater process exits mid-promotion', (t) => {
  const { command, root, temp, put, stage, get, installed } = fixture(t)
  const { artifact } = stage('1.2.0')
  approve(rehearse(command, artifact))
  const child = interruptedCommand(temp, ['apply', '--project', root, ...artifact])
  assert.equal(child.status, 77, child.stderr)
  assert.deepEqual(get(MANIFEST), Buffer.from(installed[MANIFEST] ?? ''))
  const partial = get(CORE_LINT)
  assert.notDeepEqual(partial, Buffer.from(installed[CORE_LINT] ?? ''))
  assert.ok(get(CORE_SCHEMA).includes(Buffer.from('1.2.0')))
  assert.throws(() => command('preview', '--version', '1.2.0'), /operation is pending/)
  put(CORE_LINT, '// team edit during interruption\n')
  assert.throws(() => command('recover'), /reconcile before proceeding/)
  put(CORE_LINT, partial)
  assert.deepEqual(command('recover'), { status: 'recovered', operation: 'apply' })
  assert.deepEqual(
    readdirSync(join(root, STATE)).filter((path) => path.startsWith('stage-')),
    [],
  )
  checkFiles(root, installed)
  assert.throws(() => get(CORE_SCHEMA), { code: 'ENOENT' })
  assert.equal(command('recover').status, 'unchanged')
  assert.equal(command('apply', ...artifact).status, 'applied')
})

test('recovers an interrupted rollback and restores the original manifest on retry', (t) => {
  const { command, root, temp, put, stage, get, installed } = fixture(t)
  const formattedManifest = Buffer.from(' \n' + installed[MANIFEST] + '\n', 'utf8')
  put(MANIFEST, formattedManifest)
  const { artifact } = stage('1.2.0')
  approve(rehearse(command, artifact))
  command('apply', ...artifact)
  const current = get(MANIFEST)
  const child = interruptedCommand(temp, ['rollback', '--project', root])
  assert.equal(child.status, 77, child.stderr)
  assert.throws(() => get(CORE_SCHEMA), { code: 'ENOENT' })
  assert.deepEqual(command('recover'), { status: 'recovered', operation: 'rollback' })
  assert.deepEqual(get(MANIFEST), current)
  assert.ok(get(CORE_SCHEMA).includes(Buffer.from('1.2.0')))
  assert.equal(command('rollback').status, 'rolled-back')
  assert.deepEqual(get(MANIFEST), formattedManifest)
  assert.throws(() => get(CORE_SCHEMA), { code: 'ENOENT' })
})

test('official ESM reports load in a CommonJS project without changing its root package', (t) => {
  const { command, put, stage, get } = fixture(t)
  const config = '{"name":"example","type":"commonjs"}'
  put('package.json', config)
  const plan = stage('1.1.0')
  approve(rehearse(command, plan.artifact))
  assert.equal(command('apply', ...plan.artifact).status, 'applied')
  assert.equal(get('package.json').toString(), config)
})

test('the API data lifecycle ships through rehearsal and rolls back without rewriting custom files', (t) => {
  const { root, stage, command, local, get } = fixture(t)
  const { artifact } = stage('1.3.0')
  approve(rehearse(command, artifact))
  assert.equal(command('apply', ...artifact).status, 'applied')
  assert.ok(get('tools/core/api-data-index.ts').includes(Buffer.from('prepareData')))
  checkFiles(root, local)
  assert.equal(command('rollback').status, 'rolled-back')
  assert.throws(() => get('tools/core/api-data-index.ts'), { code: 'ENOENT' })
  checkFiles(root, local)
})

test('API 1.4.1 adds canonical attempt isolation without changing 1.4.0', () => {
  const previous = officialRelease('api', '1.4.0')
  assert.equal(
    previous.manifest.revision,
    'e583411be934720249f1d8ed3d112a8647fc45760f7a033bc81b859108b37ef0',
  )
  const current = officialRelease('api', '1.4.1')
  const journal = 'tools/core/api-data-journal.ts'
  assert.doesNotMatch(previous.files[journal] ?? '', /reserve_attempt_once/)
  assert.match(current.files[journal] ?? '', /reserve_attempt_once/)
  assert.throws(() => officialRelease('playwright', '1.4.1'), /API profile/)
})

test('API 1.3.0 retains the original manifest and capture model bytes', () => {
  const release = officialRelease('api', '1.3.0')
  // Digests of the original release before the capture model acquired the runner phase.
  assert.equal(
    digest(serialize(release.manifest)),
    '1563c74ded7e739b0f39d0392b2785de94984d0f48328dd59a8d0f1ecfb4b0a2',
  )
  assert.equal(
    release.manifest.files[CAPTURE_MODEL],
    '4a17bb6e186cef7a9d6fd1cc73ac97ef2f4d95132040eaf3dab4b00ac0a9b028',
  )
})

test('a divergent API 1.3.0 manifest blocks the update even when its digests match local files', (t) => {
  const { command, put, stage } = fixture(t, 'api', '1.3.0')
  const base = officialRelease('api', '1.3.0')
  const newerModel = officialRelease('api', '1.4.0').files[CAPTURE_MODEL]
  assert.ok(newerModel)
  put(CAPTURE_MODEL, newerModel)
  put(
    MANIFEST,
    serialize({
      ...base.manifest,
      revision: digest(serialize({ ...base.files, [CAPTURE_MODEL]: newerModel })),
      files: { ...base.manifest.files, [CAPTURE_MODEL]: digest(newerModel) },
    }),
  )

  const { artifact, preview } = stage('1.4.0')
  assert.equal(preview.status, 'blocked')
  assert.ok('problems' in preview)
  assert.deepEqual(preview.problems, ['Installed manifest diverges from the embedded release'])
  assert.throws(() => command('rehearse', ...artifact), /Toolkit update blocked/)
})

test('promotes API 1.3.0 to 1.4.0 with reviewed evidence and rolls back byte for byte', (t) => {
  const { command, get, installed, local, root, stage } = fixture(t, 'api', '1.3.0')
  const { artifact, preview, copy } = stage('1.4.0')
  assert.equal(preview.status, 'ready')
  assert.ok('decisions' in preview)
  assert.equal(preview.from, '1.3.0')
  assert.deepEqual(
    preview.decisions.filter(({ action }) => action === 'replace').map(({ path }) => path),
    [CAPTURE_MODEL, CORE_SCHEMA, CORE_REPORT, MANIFEST],
  )
  const rehearsal = rehearse(command, artifact)
  const { manifest, files } = officialRelease('api', '1.4.0')
  const target = { ...files, [MANIFEST]: serialize(manifest) }
  checkFiles(root, installed)
  checkFiles(copy, target)
  assert.ok(rehearsal.checks.includes('api-capture-runner-phase'))
  assert.deepEqual(rehearsal.requiredChecks, ['lint', 'report', 'schema', 'extensions'])
  assert.throws(() => command('apply', ...artifact), /Missing rehearsal approval/)

  approve(rehearsal)
  assert.equal(command('apply', ...artifact).status, 'applied')
  checkFiles(root, { ...target, ...local })
  assert.match(get(CAPTURE_MODEL).toString(), /'readback', 'runner', 'cleanup'/u)
  assert.equal(command('preview', '--version', '1.4.0').status, 'unchanged')
  assert.equal(command('preview', '--version', '1.3.0').status, 'blocked')

  assert.equal(command('rollback').status, 'rolled-back')
  checkFiles(root, { ...installed, ...local })
  assert.equal(command('preview', '--version', '1.3.0').status, 'unchanged')
})

test('the runner capture toolkit is exclusive to the API profile', () => {
  for (const profile of ['playwright', 'cypress'] as const)
    assert.throws(
      () => officialRelease(profile, '1.4.0'),
      /Toolkit 1\.4\.0 requires the API profile/,
    )
})
