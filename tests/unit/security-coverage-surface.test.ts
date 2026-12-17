import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { dependencyInfo } from '../../src/modules/security/surface/deps.js'
import { collectSources } from '../../src/modules/security/surface/walk.js'

function write(root: string, path: string, text: string) {
  const full = join(root, path)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, text)
}

test('collectSources skips heavy folders, binaries, minified bundles and unknown files', () => {
  const root = mkdtempSync(join(tmpdir(), 'qa-walk-'))
  write(root, 'src/app.ts', 'export const a = 1\n')
  write(root, 'src/app.test.ts', 'test\n')
  write(root, 'node_modules/x/index.js', 'x\n')
  write(root, 'src/bin.js', 'a\u0000b\n')
  write(root, 'src/big.min.js', 'x\n')
  write(root, 'src/bundle.js', 'x'.repeat(30_000))
  write(root, 'src/readme.txt', 'text\n')
  write(root, '.env.local', 'A=1\n')
  write(root, 'Dockerfile', 'FROM node\n')
  write(root, 'package.json', '{}')
  write(root, 'lib/Lib.csproj', '<Project/>')
  const result = collectSources([root, join(root, 'missing')], root)
  const paths = result.files.map((file) => file.path).sort()
  assert.deepEqual(paths, ['.env.local', 'Dockerfile', 'src/app.test.ts', 'src/app.ts'])
  assert.equal(result.files.find((file) => file.path === 'src/app.test.ts')?.isTest, true)
  assert.equal(result.files.find((file) => file.path === 'src/app.ts')?.isTest, false)
  assert.deepEqual(result.manifests.map((item) => item.path).sort(), [
    'lib/Lib.csproj',
    'package.json',
  ])
  assert.equal(result.truncated, false)
})

test('collectSources reads a single file and reports absolute paths outside the base', () => {
  const root = mkdtempSync(join(tmpdir(), 'qa-walk-'))
  const other = mkdtempSync(join(tmpdir(), 'qa-walk-other-'))
  write(other, 'one.py', 'print(1)\n')
  const result = collectSources([join(other, 'one.py')], root)
  assert.equal(result.files.length, 1)
  assert.equal(result.files[0]?.lang, 'py')
  assert.match(result.files[0]?.path ?? '', /one\.py$/)
  assert.ok(!(result.files[0]?.path ?? '').startsWith('..'))
})

test('dependencyInfo flags remote versions, install hooks and invalid JSON', () => {
  const none = () => false
  const bad = dependencyInfo('a/package.json', '{nope', none)
  assert.deepEqual(bad.risky, ['JSON inválido'])
  const npm = dependencyInfo(
    'a/package.json',
    JSON.stringify({
      dependencies: { x: 'latest', y: '^1.0.0', z: 'github:a/b' },
      devDependencies: { t: '1' },
      scripts: { postinstall: 'node x', test: 'node t' },
    }),
    (path) => path === 'a/yarn.lock',
  )
  assert.equal(npm.direct, 3)
  assert.equal(npm.dev, 1)
  assert.equal(npm.lockfile, true)
  assert.deepEqual(npm.risky, ['x@latest', 'z@github:a/b', 'script postinstall'])
  const composer = dependencyInfo(
    'composer.json',
    JSON.stringify({ require: { 'a/b': '*' }, 'require-dev': { 'c/d': '1' } }),
    none,
  )
  assert.equal(composer.direct, 1)
  assert.equal(composer.dev, 1)
  assert.equal(composer.lockfile, false)
})

test('dependencyInfo reads line based manifests and lockfiles', () => {
  const none = () => false
  const reqs = dependencyInfo('requirements.txt', 'flask==2.0\nrequests\ndjango>=3\n', none)
  assert.equal(reqs.direct, 3)
  assert.deepEqual(reqs.risky, ['requests', 'django>=3'])
  assert.equal(reqs.lockfile, true)
  assert.equal(dependencyInfo('requirements.txt', 'flask\n', none).lockfile, false)
  const pom = dependencyInfo(
    'pom.xml',
    '<artifactId>a</artifactId>\n<version>1-SNAPSHOT</version>',
    none,
  )
  assert.equal(pom.ecosystem, 'maven')
  const kts = dependencyInfo(
    'build.gradle.kts',
    "implementation('a:b:1.+')\napi 'x:y:latest'",
    none,
  )
  assert.equal(kts.ecosystem, 'gradle')
  assert.equal(kts.direct, 2)
  const go = dependencyInfo(
    'go.mod',
    'require a/b v1.0.0 // x\n a/c v0.0.0\n',
    (p) => p === 'go.sum',
  )
  assert.equal(go.ecosystem, 'go')
  assert.equal(go.lockfile, true)
  const gem = dependencyInfo('Gemfile', "gem 'a', git: 'x'\ngem 'b'", none)
  assert.deepEqual(gem.risky, ["gem 'a', git: 'x'"])
})
