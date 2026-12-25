import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { diffVersions, withoutGenerated } from '../../src/modules/performance/shared/diff.js'
import { listFiles } from '../../src/modules/performance/shared/tree.js'

const files: Record<string, string> = {
  'src/app.ts': 'export const size = 1\n',
  'src/build/plan.ts': 'export const plan = 1\n',
  'src/coverage/policy.ts': 'export const policy = 1\n',
  'src/data/rates.ts': 'export const rate = 1\n',
  '.angular/cache/x/chunk.js': 'var a = 1\n',
  '.vite/deps/lib.js': 'var a = 1\n',
  '.next/cache/page.js': 'var a = 1\n',
  '.svelte-kit/out.js': 'var a = 1\n',
  'coverage/report.js': 'var a = 1\n',
  'build/main.js': 'var a = 1\n',
  '.eslintcache': '[]\n',
  // A build folder is one at the root of a project, never a route of the pages.
  'app/build/page.tsx': 'export const page = 1\n',
  'public/build/app.js': 'var a = 1\n',
  'static/js/dist/app.js': 'var a = 1\n',
  'web/package.json': '{ "v": 1 }\n',
  'web/out/page.js': 'var a = 1\n',
}

function write(folder: string, content: (name: string) => string): void {
  for (const name of Object.keys(files)) {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true })
    writeFileSync(path.join(folder, name), content(name))
  }
}

test('caches and build outputs stay out of the diff, and source folders stay in', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-ignored-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  write(path.join(root, 'before'), (name) => files[name]!)
  write(path.join(root, 'after'), (name) => files[name]!.replaceAll('1', '2') + '\n')
  const version = (pasta: string) => ({ descricao: pasta, pasta, comando: ['node'] })
  const { text, leftOut } = diffVersions(
    {
      cwd: root,
      dir: path.join(root, 'evidence'),
      mission: { versoes: { original: version('before'), changed: version('after') } },
    },
    'original',
    'changed',
  )
  assert.deepEqual(
    [...text.matchAll(/^diff --git a\/(\S+)/gm)].map((match) => match[1]),
    [
      'app/build/page.tsx',
      'src/app.ts',
      'src/build/plan.ts',
      'src/coverage/policy.ts',
      'src/data/rates.ts',
      'web/package.json',
    ],
  )
  assert.match(withoutGenerated(text), /app\/build\/page\.tsx/)
  assert.deepEqual(leftOut, [])
})

test('the cache under a build folder is not part of what identifies a version', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-tree-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  write(root, (name) => files[name]!)
  writeFileSync(path.join(root, '.next', 'server.js'), 'x')
  const listed = listFiles(root, { skip: [], isSource: () => false })
  assert.ok(listed.includes('.next/server.js'))
  assert.ok(!listed.some((name) => /^(\.angular|\.vite|\.next\/cache)\//.test(name)))
})

const section = (file: string) =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-a\n+b\n`

test('a diff saved before is shown without the generated files', () => {
  const saved = [
    section('.angular/cache/a.js'),
    section('src/app.ts'),
    'diff --git b/.cache/new.js b/.cache/new.js\n+x\n',
    `Binary file added: coverage/icon.png ${'a'.repeat(16)}\n`,
    `Binary file changed: src/logo.png ${'b'.repeat(16)}\n`,
  ].join('')
  assert.equal(
    withoutGenerated(saved),
    `${section('src/app.ts')}Binary file changed: src/logo.png ${'b'.repeat(16)}\n`,
  )
  assert.equal(withoutGenerated(section('build/a.js')), '')
})
