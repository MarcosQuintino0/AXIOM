import type { RunContext, JsonObject } from '../core/types.js'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { read, digest, save, now, requireThat as check, checkOutput } from '../core/store.js'
import { scopedPath, safeRelative } from '../context/safety.js'
import { sealed } from './review.js'
import { latestReceipt, testSource, verifiedRetest } from './lifecycle.js'
import { runRegression, loopbackUrl } from './lifecycle-regression.js'
import { words } from '../context/sources.js'

// Select first. Only replay reviewed declarative steps; never import arbitrary project files.
/** Select reviewed regressions by impact. Running them also requires an explicit synthetic fixture and version. */
export async function suite(ctx: RunContext, input: JsonObject = {}) {
  const { state: s, dir, root } = ctx
  const ids = input.findings
  check(s.closed, 'Feche a investigação antes de selecionar regressões')
  check(
    ids === undefined ||
      (Array.isArray(ids) &&
        ids.length > 0 &&
        ids.every((id) => /^F[1-9]\d*$/.test(id)) &&
        new Set(ids).size === ids.length),
    'Seleção inválida',
  )
  const changed = new Set(
    words((s.analysis?.changes ?? []).map((c: JsonObject) => c.source).join(' ')),
  )
  const candidates = []
  for (const f of sealed(ctx).findings) {
    if (ids && !ids.includes(f.id)) continue
    const folder = join(dir, 'bugs', f.id),
      file = join(folder, 'bug.json')
    if (!existsSync(file)) continue
    const review = read(join(dir, 'reviews.json')).findLast((r: JsonObject) => r.finding === f.id)
    if (review?.reportHash !== s.reportHash || review.verdict !== 'confirmed') continue
    const bug = read(file)
    if (bug.status !== 'fixed') continue
    check(bug.reportHash === s.reportHash && bug.finding === f.id, 'Chamado fora da revisão atual')
    if (latestReceipt(folder, bug, 'retest')?.status !== 'fixed') continue
    verifiedRetest(folder, bug)
    const latest = latestReceipt(folder, bug, 'automate')
    if (latest?.status !== 'validated') continue
    const stepFile = join(
      folder,
      dirname(bug.history.findLast((r: JsonObject) => r.action === 'automate').receipt),
      'steps.json',
    )
    check(digest(readFileSync(stepFile)) === latest.stepsHash, 'Plano da regressão alterado')
    const steps = read<JsonObject[]>(stepFile)
    const path = safeRelative(latest.test)
    check(
      path &&
        digest(readFileSync(await scopedPath(root, path))) === latest.testHash &&
        digest(testSource(latest.title, steps)) === latest.testHash,
      'Teste gerado alterado',
    )
    const overlap = [
      ...new Set(
        words(f.title + ' ' + f.source + ' ' + latest.title).filter((w) => changed.has(w)),
      ),
    ]
    candidates.push({ id: f.id, title: latest.title, test: path, overlap, steps })
  }
  if (ids) check(ids.length === candidates.length, 'Seleção inclui regressão indisponível')
  candidates.sort((a, b) => b.overlap.length - a.overlap.length)
  const selection = candidates.map(({ steps, ...c }) => c)
  if (!input.execute) return { selection }
  check(
    input.execute === true &&
      input.synthetic === true &&
      typeof input.version === 'string' &&
      input.version.trim() &&
      ids,
    'Confirme massa sintética, versão e lista de regressões',
  )
  const url = loopbackUrl(input.url).href
  const folder = join(dir, 'suites', randomUUID())
  checkOutput(join(dir, 'suites'), true)
  mkdirSync(folder, { recursive: true })
  const record: {
    version: string
    started: string
    selection: typeof selection
    results: JsonObject[]
    finished?: string
    passed?: boolean
  } = { version: input.version, started: now(), selection, results: [] }
  const file = join(folder, 'suite.json')
  save(file, record)
  for (const c of candidates) {
    const outDir = join(folder, c.id)
    mkdirSync(outDir)
    const result = await runRegression({ baseUrl: url, steps: c.steps, outDir })
    save(join(outDir, 'result.json'), result)
    record.results.push({ finding: c.id, status: result.status, step: result.error?.step })
    save(file, record)
    if (result.status === 'error') break
  }
  record.finished = now()
  record.passed =
    record.results.length === selection.length && record.results.every((r) => r.status === 'passed')
  save(file, record)
  return { ...record, file }
}
