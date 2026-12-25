import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { readReviews } from '../../scripts/gates/integrity-reviews.js'
import { checkRecords, gatherChanges, recordFolders } from '../../scripts/records.js'

const tsx = import.meta.resolve('tsx')
const integrity = resolve('scripts/check-integrity.ts')

interface Result {
  losses: { id: string }[]
  replacements: Record<string, string>
  errors: string[]
  reviewed: unknown[]
}

function write(root: string, file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

function suite(expected: string) {
  return `import assert from 'node:assert/strict'
import test from 'node:test'

test('adds the values', () => {
  const total = [1, 2].length
  assert.equal(total, ${expected})
})
`
}

// A repository without remotes, only to reproduce two branches that start from one base.
function sandbox(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-records-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-b', 'main')
  git('config', 'user.name', 'Synthetic')
  git('config', 'user.email', 'synthetic@example.invalid')
  git('config', 'core.autocrlf', 'false')
  git('config', 'commit.gpgsign', 'false')
  write(root, '.gitignore', 'artifacts/\n')
  write(root, 'CHANGELOG.md', '# Mudanças\n\n## 1.0.0 · Em desenvolvimento\n\n- Anterior.\n')
  write(root, 'docs/arquitetura/decisoes/README.md', '# Decisões\n')
  write(root, 'evals/experiments/README.md', '# Hipóteses\n')
  write(root, 'evals/results/sample.md', 'The synthetic comparison kept every case.\n')
  write(root, 'skills/qa-sample/SKILL.md', '# Sample\n')
  write(root, 'tests/first.test.ts', suite('2'))
  write(root, 'tests/second.test.ts', suite('2'))
  git('add', '.')
  git('commit', '-m', 'base')
  return { root, git, base: git('rev-parse', 'HEAD') }
}

function inspect(root: string, base: string) {
  const run = spawnSync(process.execPath, ['--import', tsx, integrity], {
    cwd: root,
    env: { ...process.env, QA_BASE_SHA: base, GITHUB_HEAD_REF: 'codex/feature/sample' },
    encoding: 'utf8',
  })
  const report = join(root, 'artifacts/engineering/integrity.json')
  const result = JSON.parse(readFileSync(report, 'utf8')) as Result
  return { ...result, status: run.status }
}

function deliver(repo: ReturnType<typeof sandbox>, subject: string, file: string) {
  const { root, git, base } = repo
  const name = '2026-01-02-' + subject
  git('switch', '-c', subject, base)
  write(root, file, suite('3 - 1 + total - total'))
  const { losses, replacements } = inspect(root, base)
  const review = {
    id: losses[0]?.id,
    reason: 'The replacement still rejects a wrong total.',
    reference: '#1',
    replacement: file,
    replacementHash: replacements[file],
  }
  write(root, `quality/integrity-reviews/${base}/${subject}.json`, JSON.stringify([review]))
  write(root, `mudancas/${name}.md`, `Entrega ${subject}. Impacto PATCH.\n`)
  write(root, `docs/arquitetura/decisoes/${name}.md`, `# ${name} · Escolha\n`)
  write(root, `evals/experiments/${name}.md`, '# Hipótese\n')
  write(
    root,
    `evals/aprendizados/${name}.md`,
    `# ${name} · Nota
- Visibilidade · interna
- Estado · observação
- Escopo · qa-sample
- Intervenção · Separar registros
- Comparação · Antes e depois
- Resultado · Sem conflito
- Custo · Sem medição
- Limites · Caso sintético
- Evidência · [Relatório](../results/sample.md)
- Trecho · synthetic comparison kept every case
- Revisão · Sintética
`,
  )
  git('add', '.')
  git('commit', '-m', 'feat: ' + subject)
}

test('the records of this checkout are valid', () => {
  assert.doesNotThrow(() => checkRecords(process.cwd()))
})

test('two branches that only add records merge cleanly and pass the verifiers', (context) => {
  const repo = sandbox(context)
  const { root, git, base } = repo
  deliver(repo, 'first', 'tests/first.test.ts')
  deliver(repo, 'second', 'tests/second.test.ts')
  git('merge', '--no-edit', 'first')

  const report = inspect(root, base)
  assert.deepEqual(report.errors, [])
  assert.equal(report.status, 0)
  assert.equal(report.reviewed.length, 2)
  assert.equal(checkRecords(root), 2)

  assert.equal(gatherChanges(root), 2)
  assert.match(
    readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
    /## 1\.0\.0 · Em desenvolvimento\n\n- Entrega second\. Impacto PATCH\.\n- Entrega first\. Impacto PATCH\.\n- Anterior\./,
  )
  assert.ok(!existsSync(join(root, 'mudancas/2026-01-02-first.md')))
})

test('a repeated review identifier or an invalid review file blocks', (context) => {
  const repo = sandbox(context)
  const { root, base } = repo
  deliver(repo, 'first', 'tests/first.test.ts')
  const folder = `quality/integrity-reviews/${base}`
  const review = readFileSync(join(root, folder, 'first.json'), 'utf8')

  write(root, `quality/integrity-reviews/${base}.json`, review)
  assert.match(inspect(root, base).errors.join(), /duplicate or outdated integrity review/)
  rmSync(join(root, `quality/integrity-reviews/${base}.json`))
  assert.equal(inspect(root, base).status, 0)

  for (const [name, text] of [
    ['broken.json', '{'],
    ['object.json', '{}'],
    ['notes.txt', '[]'],
  ] as const) {
    write(root, `${folder}/${name}`, text)
    assert.throws(() => readReviews(root, base), name)
    rmSync(join(root, folder, name))
  }
})

test('invalid changes and records are refused', (context) => {
  const { root } = sandbox(context)
  const refused = (file: string, text: string, message: RegExp) => {
    write(root, file, text)
    assert.throws(() => checkRecords(root), message, file)
    rmSync(join(root, file))
  }
  const change = 'mudancas/2026-01-02-sample.md'
  refused('mudancas/sample.md', 'Texto. Impacto PATCH.', /AAAA-MM-DD/)
  refused(change, '- Texto. Impacto PATCH.', /parágrafo/)
  refused(change, 'Texto.\n\nImpacto PATCH.', /parágrafo/)
  refused(change, 'Texto sem impacto.', /Impacto/)
  refused(change, '[Guia](docs/missing.md). Impacto PATCH.', /link/)
  refused(change, '[Outra](./mudancas/2026-01-02-other.md). Impacto PATCH.', /outra mudança/)
  const [decision, experiment, lesson] = recordFolders.map(({ last }) =>
    String(last + 1).padStart(4, '0'),
  )
  refused(`docs/arquitetura/decisoes/${decision}-next.md`, '# Next\n', /AAAA-MM-DD/)
  refused(`evals/experiments/EXP-${experiment}.md`, '# Next\n', /AAAA-MM-DD/)
  refused(`evals/aprendizados/APR-${lesson}.md`, '# Next\n', /AAAA-MM-DD/)
  write(root, 'evals/experiments/README.md', '[Listed](2026-01-02-sample.md)\n')
  refused('evals/experiments/2026-01-02-sample.md', '# Listed\n', /índice/)
})

test('changes are only gathered into the section in development', (context) => {
  const { root } = sandbox(context)
  const released = '# Mudanças\n\n## 1.0.0 · 2026-01-01\n\n- Anterior.\n'
  write(root, 'CHANGELOG.md', released)
  write(root, 'mudancas/2026-01-02-sample.md', 'Texto. Impacto PATCH.\n')
  assert.throws(() => gatherChanges(root), /desenvolvimento/)
  assert.equal(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), released)
  assert.ok(existsSync(join(root, 'mudancas/2026-01-02-sample.md')))
})
