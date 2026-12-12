import { gitEvidence, runGit, validRef, verifyGitDirectory } from './git.mjs'
import { analyzeLines } from './impact-signals.mjs'
import { cachedIndex, contentId } from './intelligence-store.mjs'
import { codeTokens, distinct, projectPath, text, tokens } from './intelligence-evidence.mjs'

const fullHash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const changeSignals = {
  access: /^(?:auth|authentication|authorization|authorize|permission|policy|role|session|guard|rbac|acl|permissao|acesso)$/,
  contract: /^(?:schema|migration|migrations|validation|validate|validator|serializ\w*|contract|transaction|contrato|validacao)$/,
  recovery: /^(?:timeout|retry|retries|fallback|exception|rollback|catch|falha)$/,
  dependency: /^(?:dependency|dependencies|lockfile|package|requirements|pom|gradle|cargo|gemfile)$/,
}

export const inside = (root, file) => root === '.' || file.startsWith(root + '/')
export const fileInRepo = (root, file) => root === '.' ? file : file.slice(root.length + 1)

async function resolveRef(directory, ref) {
  if (!validRef(ref)) throw Error('Referência inválida')
  const value = (await runGit(directory, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], 1024)).trim()
  if (!fullHash.test(value)) throw Error('Hash de commit inválido')
  return value
}

function changesForPatch(source, hunks) {
  const edits = []
  const snapshots = { base: [], head: [] }
  for (const hunk of hunks) {
    let old = hunk.oldStart
    let added = hunk.newStart
    for (const row of hunk.text.split('\n')) {
      const marker = row[0]
      if (!['+', '-', ' '].includes(marker)) continue
      const raw = row.slice(1)
      const update = (side, line, edited) => {
        if (!line) return
        snapshots[side].push({ text: raw, line, edited, version: side })
        if (edited) edits.push({ side, line, terms: codeTokens(raw) })
      }
      if (marker !== '+') update('base', old++, marker === '-')
      if (marker !== '-') update('head', added++, marker === '+')
    }
  }
  const signals = []
  for (const [side, lines] of Object.entries(snapshots)) {
    analyzeLines(lines, source, 'file', ({ type, value, role, line, edited }) => {
      if (edited && ['endpoint', 'symbol', 'table'].includes(type) && text(value, 180) === value && signals.length < 24)
        signals.push({ type, value, role, line, side })
    })
  }
  const pathTerms = tokens(source)
  const features = Object.entries(changeSignals).flatMap(([feature, pattern]) => {
    const matching = edits.filter((edit) => edit.terms.some((term) => pattern.test(term)))
    return matching.length || pathTerms.some((term) => pattern.test(term))
      ? [{ feature, lines: matching.slice(0, 3).map(({ side, line }) => ({ side, line })) }]
      : []
  })
  return {
    lines: edits.slice(0, 10).map(({ side, line }) => ({ side, line })),
    terms: distinct([...pathTerms, ...signals.flatMap(({ value }) => tokens(value)), ...edits.flatMap(({ terms }) => terms)]).slice(0, 120),
    signals, features,
  }
}

async function collectRange(root, repo) {
  const gaps = []
  const result = await gitEvidence(root, [{ path: repo.path, name: repo.repository, base: repo.base, head: repo.head }],
    () => 0, gaps)
  const changes = result.changes.flatMap(({ source, status, layer, hunks }) => {
    if (!projectPath(source) || projectPath(source) !== source) {
      gaps.push({ code: 'git-paths-omitted' })
      return []
    }
    return [{ source, status, layer, ...changesForPatch(source, hunks) }]
  })
  return { changes, gaps, available: result.provenance.length === 1 }
}

export async function indexGit(root, specs, store, stats, gaps) {
  if (!Array.isArray(specs)) specs = []
  if (specs.length > 4) gaps.push({ code: 'repository-limit' })
  const seen = new Set()
  const repositories = []
  const changes = []
  for (const spec of specs.slice(0, 4)) {
    const relative = projectPath(spec?.path, { dot: true })
    const key = process.platform === 'win32' ? relative?.toLowerCase() : relative
    if (!relative || seen.has(key) || !validRef(spec?.base) || !validRef(spec?.head)) {
      gaps.push({ code: 'invalid-git-scope' })
      continue
    }
    seen.add(key)
    const label = text(spec.name, 80) || relative
    try {
      const directory = await verifyGitDirectory(root, relative)
      const [base, head] = await Promise.all([resolveRef(directory, spec.base), resolveRef(directory, spec.head)])
      const repo = { directory, path: relative, repository: label, base, head }
      const data = await cachedIndex(store, stats, gaps, contentId(['git', relative, label, base, head]), async () => {
        const result = await collectRange(root, repo)
        if (!result.available) throw Error('Metadados Git indisponíveis')
        return result
      }, (entry) => !entry.gaps.some(({ code }) => code === 'git-patch-unavailable'))
      repositories.push(repo)
      gaps.push(...data.gaps)
      for (const change of data.changes) changes.push({ ...change, repository: label, path: relative, base, head })
    } catch {
      gaps.push({ code: 'git-unavailable', source: label })
    }
  }
  if (!repositories.length) gaps.push({ code: 'git-evidence-missing' })
  else if (!changes.length) gaps.push({ code: 'git-no-visible-changes' })
  return { repositories, changes }
}

async function isAncestor(directory, before, after) {
  await runGit(directory, ['merge-base', '--is-ancestor', before, after], 1024)
}

async function candidateRange(repo, knownGood, knownBad) {
  const { directory, base, head } = repo
  const [good, bad] = await Promise.all([
    knownGood ? resolveRef(directory, knownGood) : base,
    knownBad ? resolveRef(directory, knownBad) : head,
  ])
  await isAncestor(directory, base, good)
  await isAncestor(directory, good, bad)
  await isAncestor(directory, bad, head)
  return { good, bad }
}

export async function commitsForFiles(repositories, files, { knownGood, knownBad }, gaps) {
  if ((knownGood || knownBad) && repositories.length !== 1) {
    gaps.push({ code: 'commit-bounds-need-single-repository' })
    return []
  }
  const commits = new Map()
  const pathsByLength = repositories.slice().sort((left, right) => right.path.length - left.path.length)
  for (const repo of pathsByLength) {
    const selected = files.filter((source) => pathsByLength.find(({ path }) => inside(path, source)) === repo)
    if (!selected.length) continue
    let range
    try {
      range = await candidateRange(repo, knownGood, knownBad)
    } catch {
      gaps.push({ code: 'commit-range-unavailable-or-diverged', source: repo.repository })
      continue
    }
    for (const source of selected) {
      try {
        const log = await runGit(repo.directory, [
          'log', '--full-history', '--format=%H%x00%ct%x00%s', '--no-notes',
          '-n', '41', range.good + '..' + range.bad, '--', fileInRepo(repo.path, source),
        ], 256 * 1024)
        const rows = log.trimEnd().split('\n').filter(Boolean)
        if (rows.length > 40) gaps.push({ code: 'commit-candidate-limit', source })
        for (const row of rows.slice(0, 40)) {
          const [hash, time, title] = row.split('\0')
          if (!fullHash.test(hash) || !/^\d{1,12}$/.test(time)) continue
          const key = repo.path + ':' + hash
          if (!commits.has(key)) commits.set(key, {
            commit: hash, repository: repo.repository, path: repo.path, subject: text(title, 180),
            time: Number(time), sources: [], range,
          })
          commits.get(key).sources.push(source)
        }
      } catch {
        gaps.push({ code: 'commit-log-unavailable', source })
      }
    }
  }
  return [...commits.values()]
}
