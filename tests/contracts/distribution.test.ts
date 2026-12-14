import { strict as assert } from 'node:assert'
import { execSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { runRegression } from 'qa-intelligence/regression'

const root = fileURLToPath(new URL('../..', import.meta.url))
const legacy = join(root, 'src/cli.mjs')
const compiled = join(root, 'dist/cli.js')

function invoke(entry: string, ...args: string[]) {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: 'utf8',
    cwd: tmpdir(),
    timeout: 10000,
  })
}

test('the compatibility launcher and compiled CLI load the same skill outside the checkout', () => {
  const skill = readFileSync(join(root, 'skills/qa-investigar/SKILL.md'), 'utf8').trim()
  for (const entry of [legacy, compiled]) {
    const result = invoke(entry, 'skill')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), skill)
  }
})

test('the compiled CLI resumes schema 1 sessions and rejects changed missions without resetting evidence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-legacy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mission = {
    url: 'http://127.0.0.1:8080',
    mode: 'ticket',
    prompt: 'Verify the total',
    environment: 'lab',
    authorized: true,
  }
  const prior = {
    schema: 1,
    id: 'legacy-session',
    opened: new Date().toISOString(),
    missionHash: createHash('sha256').update(JSON.stringify(mission)).digest('hex'),
    events: [{ command: 'orient', status: 'ok' }],
    hypotheses: [],
    runs: [],
    contextCalls: 0,
    extension: { marker: 'preserve' },
  }
  const file = join(dir, '.qa', 'state.json')
  const input = join(dir, 'mission.json')
  mkdirSync(join(dir, '.qa'))
  writeFileSync(input, JSON.stringify(mission))
  writeFileSync(file, JSON.stringify(prior))
  const result = invoke(legacy, '--root', dir, 'mission')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).budget.maxRuns, 12)
  writeFileSync(input, JSON.stringify({ ...mission, prompt: 'Changed' }))
  const rejected = invoke(compiled, '--root', dir, 'mission')
  assert.equal(rejected.status, 1)
  assert.match(JSON.parse(rejected.stderr).error, /Missão mudou/)
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(saved.id, prior.id)
  assert.equal(saved.missionHash, prior.missionHash)
  assert.deepEqual(saved.extension, prior.extension)
  assert.deepEqual(saved.events[0], prior.events[0])
  assert.deepEqual(
    saved.events.slice(1).map((entry: { status: string }) => entry.status),
    ['ok', 'error'],
  )
})

test('published regression entry rejects an empty plan before starting a browser', async () => {
  await assert.rejects(
    runRegression({ baseUrl: 'http://localhost:8080', steps: [] }),
    /1 a 100 passos/,
  )
})

test('npm includes the build, declarations and offline assets in the installable package', () => {
  // The checkout also contains ignored files. Only npm knows which ones ship.
  const manifest = execSync('npm pack --dry-run --json --ignore-scripts', {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
  })
  const packages: { files: { path: string }[] }[] = JSON.parse(manifest)
  const files = new Set(packages[0]?.files.map((file) => file.path))
  for (const path of [
    'src/cli.mjs',
    'dist/cli.js',
    'dist/modules/lifecycle-regression.js',
    'dist/modules/lifecycle-regression.d.ts',
    'dist/modules/guide/guide.css',
    'dist/modules/guide/guide.js',
    'docs/experiments.md',
    'skills/qa-investigar/SKILL.md',
    'skills/qa-investigar/references/protocolo.md',
    'skills/qa-investigar/references/inicio.md',
  ])
    assert.ok(files.has(path), 'Missing package file: ' + path)
})
