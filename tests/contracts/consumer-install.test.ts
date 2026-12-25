import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { port, present } from '../support/fixtures.js'

const execute = promisify(execFile)
const checkout = fileURLToPath(new URL('../..', import.meta.url))
const packageName = 'qa-intelligence'
const flags = ['--offline', '--ignore-scripts', '--no-audit', '--no-fund']
// Installing the browser measurement packages takes over a minute on the Windows runner.
const options = { encoding: 'utf8', timeout: 180_000, windowsHide: true } as const

interface PackageMetadata {
  name: string
  version: string
  private?: boolean
  engines: Record<string, string>
  bin: { qa: string }
  dependencies: Record<string, string>
  devDependencies?: Record<string, string>
}

interface LockEntry {
  dev?: boolean
}

interface PackageLock {
  lockfileVersion: number
  packages: { '': PackageMetadata & LockEntry } & Record<string, LockEntry>
}

interface Archive {
  filename: string
  integrity: string
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function writeJson(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value))
}

async function npm(cwd: string, ...args: string[]) {
  // Windows npm.cmd cannot run via execFile without a shell. Use npm's JS entry point.
  const entry =
    process.env.npm_execpath ??
    (process.platform === 'win32'
      ? join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
      : undefined)
  const command = entry ? process.execPath : 'npm'
  const argv = entry ? [entry, ...args] : args
  const { stdout } = await execute(command, argv, { ...options, cwd })
  return stdout
}

function validateManifest(manifest: PackageMetadata, locked: PackageMetadata) {
  assert.equal(manifest.name, packageName)
  assert.equal(manifest.private, true)
  assert.equal(manifest.bin.qa.replace(/^\.\//, ''), 'src/cli.mjs')
  assert.equal(locked.bin.qa, 'src/cli.mjs')
  for (const key of ['name', 'version', 'engines', 'dependencies', 'devDependencies'] as const) {
    assert.deepEqual(locked[key], manifest[key], key)
  }
}

async function installConsumer(dir: string) {
  const manifest = await readJson<PackageMetadata>(join(checkout, 'package.json'))
  const lock = await readJson<PackageLock>(join(checkout, 'package-lock.json'))
  const root = lock.packages['']
  validateManifest(manifest, root)
  const packed: Archive[] = JSON.parse(
    await npm(checkout, 'pack', ...flags, '--json', '--pack-destination', dir),
  )
  const { filename, integrity } = present(packed[0])
  assert.equal(filename, packageName + '-' + manifest.version + '.tgz')
  const resolved = 'file:' + filename
  const consumer = {
    name: 'qa-test-consumer',
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: { qa: 'qa' },
    dependencies: { [packageName]: resolved },
  }
  await writeJson(join(dir, 'package.json'), consumer)
  // A clean npm ci cache has tarballs but may not have registry metadata.
  // Pin the archive by integrity and reuse only the locked production dependency graph.
  const runtime = Object.fromEntries(
    Object.entries(lock.packages).filter(([path, entry]) => path && !entry.dev),
  )
  const { version, bin, engines, dependencies } = root
  const packages = {
    '': consumer,
    ...runtime,
    ['node_modules/' + packageName]: { version, bin, engines, dependencies, resolved, integrity },
  }
  await writeJson(join(dir, 'package-lock.json'), {
    name: consumer.name,
    version: consumer.version,
    lockfileVersion: lock.lockfileVersion,
    requires: true,
    packages,
  })
  await npm(dir, 'ci', ...flags, '--omit=dev')
  const installed = join(dir, 'node_modules', packageName)
  assert.equal(await realpath(installed), installed)
  const actual = await readJson<PackageMetadata>(join(installed, 'package.json'))
  validateManifest(actual, root)
  return { installed, version }
}

async function cli(dir: string, entry: string, ...args: string[]) {
  const { stdout } = await execute(process.execPath, [entry, ...args], { ...options, cwd: dir })
  return stdout.trim()
}

async function checkCommands(dir: string, installed: string, version: string) {
  const legacy = join(installed, 'src/cli.mjs')
  const compiled = join(installed, 'dist/cli.js')
  await access(join(dir, 'node_modules/.bin', process.platform === 'win32' ? 'qa.cmd' : 'qa'))
  const binary = await npm(dir, 'run', '--silent', '--offline', 'qa', '--', '--version')
  assert.equal(binary.trim(), 'V' + version)
  const references = [
    ['skill', 'skills/qa-investigar/SKILL.md'],
    ['help', 'skills/qa-investigar/references/protocolo.md'],
    ['actions', 'docs/experiments.md'],
  ] as const
  for (const [command, path] of references) {
    const expected = (await readFile(join(checkout, path), 'utf8')).trim()
    assert.ok(expected.length > 0)
    assert.equal(await cli(dir, legacy, command), expected)
    assert.equal(await cli(dir, compiled, command), expected)
  }
}

function stockSteps(expected: string) {
  return [
    { action: 'click', target: '#reserve' },
    { action: 'text', target: 'output', saveAs: 'units' },
    { action: 'assert', actual: { ref: 'units' }, operator: 'equals', expected },
  ]
}

async function checkRegression(dir: string, baseUrl: string) {
  const input = JSON.stringify({ baseUrl, steps: stockSteps('5') })
  const source = [
    "import { runRegression } from 'qa-intelligence/regression'",
    'const result=await runRegression(JSON.parse(process.argv[1]))',
    'console.log(JSON.stringify(result))',
  ].join('\n')
  const { stdout } = await execute(
    process.execPath,
    ['--input-type=module', '--eval', source, input],
    { ...options, cwd: dir },
  )
  const result = JSON.parse(stdout)
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  assert.ok(
    result.observations.some(
      (entry: { action: string; value: unknown }) => entry.action === 'text' && entry.value === '5',
    ),
  )
}

async function checkReport(dir: string, installed: string, url: string) {
  const entry = join(installed, 'src/cli.mjs')
  await writeJson(join(dir, 'mission.json'), {
    version: 'demo',
    mode: 'explore',
    prompt: 'Check stock',
    environment: 'lab',
    authorized: true,
    url,
  })
  const finding = {
    title: 'Unexpected stock',
    run: 'E1',
    steps: 'Click reserve',
    source: 'Synthetic stock rule',
    expected: '6 units',
    observed: '5 units',
    alternative: 'Earlier reservation',
    impact: 'Customer sees fewer units',
  }
  await writeJson(join(dir, 'plan.json'), {
    ...finding,
    hypothesis: 'Check remaining stock',
    steps: stockSteps('6'),
  })
  const result = JSON.parse(await cli(dir, entry, '--root', dir, 'run', 'plan.json'))
  assert.equal(result.status, 'failed', JSON.stringify(result.error))
  assert.equal(result.error.step, 3)
  assert.equal(result.error.actual, '5')
  assert.equal(result.error.expected, '6')
  await writeJson(join(dir, 'close.json'), {
    summary: 'Stock',
    discarded: [],
    limitations: [],
    findings: [finding],
  })
  const closed = JSON.parse(await cli(dir, entry, 'close', 'close.json'))
  const guidePath = join(dir, '.qa', 'F1.html')
  assert.deepEqual(closed.guides, [guidePath])
  const guide = await readFile(guidePath, 'utf8')
  assert.match(guide, /name="color-scheme" content="dark"/)
  assert.match(guide, /Unexpected stock/)
  for (const file of ['guide.css', 'guide.js']) {
    const resource = await readFile(join(installed, 'dist/modules/guide', file), 'utf8')
    const asset = present(resource.split('//# sourceMappingURL=')[0]).trim()
    assert.ok(asset.length > 0 && guide.includes(asset), file)
  }
  const dashboard = JSON.parse(await cli(dir, entry, 'dashboard'))
  assert.equal(dashboard.path, join(dir, '.qa', 'dashboard.html'))
  const page = await readFile(dashboard.path, 'utf8')
  assert.match(page, /Unexpected stock/)
  assert.match(page, /href="F1\.html"/)
}

async function checkAvailableSummary(dir: string) {
  const source = [
    "import { summarizeCleanup } from 'qa-intelligence/cleanup-summary'",
    "const reservation = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'",
    "const identity = {mission:'example', suite:'read', worker:'local', case:'saved', attempt:'one'}",
    "const resources = [{key:'first', id:'fixture', stage:'undone', reference:'private'}]",
    "const receipt = {schema:1,reservation,target:'example',area:'local',identity,resources,",
    "  state:'clean',reason:null,recovered:false,observation:'checked',settlement:'ready',abandonment:null}",
    "const history = () => [{event:'clean', at:Date.now(), receipt}]",
    'const result = summarizeCleanup({history, receipt:()=>receipt}, reservation, 60000)',
    'console.log(JSON.stringify(result))',
  ].join('\n')
  const { stdout } = await execute(process.execPath, ['--input-type=module', '--eval', source], {
    ...options,
    cwd: dir,
  })
  assert.deepEqual(JSON.parse(stdout), {
    schema: 1,
    status: 'available',
    state: 'clean',
    resources: 1,
  })
}

test('a clean offline consumer runs the packaged CLI, regression, dashboard and guide', async (t) => {
  // Expand Windows short paths before checking paths returned by child processes.
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'qa consumer '))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }))
  const { installed, version } = await installConsumer(dir)
  await t.test('the generated binary and both launchers expose the bundled commands', () =>
    checkCommands(dir, installed, version),
  )
  await t.test('the installed summary shares only the state and restored count', () =>
    checkAvailableSummary(dir),
  )
  await t.test('the public cleanup summary withholds missing proof', async () => {
    const source = [
      "import { summarizeCleanup } from 'qa-intelligence/cleanup-summary'",
      'const journal = { history: () => [], receipt: () => undefined }',
      "const result = summarizeCleanup(journal, '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e', 1000)",
      'console.log(JSON.stringify(result))',
    ].join('\n')
    const { stdout } = await execute(process.execPath, ['--input-type=module', '--eval', source], {
      ...options,
      cwd: dir,
    })
    assert.deepEqual(JSON.parse(stdout), { schema: 1, status: 'unavailable' })
  })
  const server = createServer((_request, response) => {
    response
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(
        '<button id="reserve" onclick="document.querySelector(\'output\').textContent=5">Reserve</button><output>6</output>',
      )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const url = 'http://127.0.0.1:' + port(server)
  await t.test('a public regression observes the updated quantity in Chromium', () =>
    checkRegression(dir, url),
  )
  await t.test('a failed stock rule produces a linked standalone dark guide', () =>
    checkReport(dir, installed, url),
  )
})
