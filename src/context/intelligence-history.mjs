import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { digest } from '../core/store.mjs'
import { boundedText, scopedPath } from './safety.mjs'
import { text } from './intelligence-evidence.mjs'

const maxJson = 2 * 1024 * 1024
const hashPattern = /^[a-f0-9]{64}$/
const findingPattern = /^F[1-9]\d{0,6}$/
const originDirectory = '.qa'
const json = async (directory, filename) => {
  const raw = await boundedText(await scopedPath(directory, filename), maxJson)
  return { value: JSON.parse(raw), raw }
}

async function readReviewedReport(root, directory, state, version) {
  try {
    if (!state.closed || !hashPattern.test(state.reportHash)) return null
    const origin = await scopedPath(root, originDirectory)
    if (await realpath(directory) !== await realpath(origin)) return null
    const [{ value: report, raw }, { value: reviews }] = await Promise.all([
      json(origin, 'report.json'), json(origin, 'reviews.json'),
    ])
    if (digest(raw) !== state.reportHash || report.id !== state.id || report.version !== version ||
      !Array.isArray(report.findings) || !Array.isArray(reviews)) return null
    return { report, reviews, reportHash: state.reportHash }
  } catch {
    return null
  }
}

function findingAt(context, id) {
  if (!context || !findingPattern.test(id)) return null
  const { report, reviews, reportHash } = context
  const decision = reviews.findLast((item) => item?.finding === id)
  const finding = report.findings.find((item) => item?.id === id)
  if (!finding || decision?.reportHash !== reportHash || decision.verdict !== 'confirmed' ||
    !Number.isFinite(Date.parse(decision.at)) || !text(decision.reproduction, 300) || !text(decision.reviewer, 120)) return null
  return {
    finding: id, reportHash, reviewedAt: decision.at, version: report.version,
    title: text(finding.title, 220), summary: text(finding.impact, 450), origin: 'confirmed-finding',
  }
}

async function libraryEntries(project, gaps) {
  if (!process.env.QA_MEMORY_DIR || !project) return []
  try {
    const library = await realpath(path.resolve(process.env.QA_MEMORY_DIR))
    const directory = await scopedPath(library, digest(project))
    if (!(await lstat(directory)).isDirectory()) return []
    const names = (await readdir(directory)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name)).sort()
    if (names.length > 80) gaps.push({ code: 'history-entry-limit' })
    const entries = []
    for (const name of names.slice(0, 80)) {
      try {
        const { value } = await json(directory, name)
        if (value.id !== name.slice(0, -5)) throw Error('Identificador de registro inválido')
        entries.push(value)
      } catch {
        gaps.push({ code: 'history-entry-unavailable' })
      }
    }
    return entries
  } catch (error) {
    if (error.code !== 'ENOENT') gaps.push({ code: 'history-library-unavailable' })
    return []
  }
}

async function libraryOrigin(origin, project, version) {
  try {
    if (!path.isAbsolute(origin) || path.basename(origin) !== originDirectory) return null
    const root = await realpath(path.dirname(origin))
    const directory = await scopedPath(root, originDirectory)
    const { value: mission } = await json(root, 'mission.json')
    if (mission.blind || mission.project !== project || mission.version !== version) return null
    const { value: state } = await json(directory, 'state.json')
    if (digest(JSON.stringify(mission)) !== state.missionHash) return null
    return readReviewedReport(root, origin, state, version)
  } catch {
    return null
  }
}

export async function confirmedHistory(ctx, project, version, gaps) {
  if (ctx.mission.blind) return { history: [], rules: [] }
  const history = new Map()
  const rules = []
  if (ctx.state.closed) {
    const local = await readReviewedReport(ctx.root, ctx.dir, ctx.state, version)
    for (const { id } of local?.report.findings.slice(0, 80) ?? []) {
      const evidence = findingAt(local, id)
      if (evidence) history.set(evidence.reportHash + evidence.finding, evidence)
    }
  }
  const reports = new Map()
  for (const entry of await libraryEntries(project, gaps)) {
    const rule = entry.rule
    const provenance = rule?.provenance
    if (!provenance || !hashPattern.test(provenance.reportHash) || typeof entry.origin !== 'string' ||
      !text(rule.version, 160) || entry.id !== digest(JSON.stringify([provenance.reportHash, provenance.finding, rule.rule]))) {
      gaps.push({ code: 'history-entry-unavailable' })
      continue
    }
    const key = JSON.stringify([entry.origin, rule.version])
    if (!reports.has(key)) reports.set(key, await libraryOrigin(entry.origin, project, rule.version))
    const evidence = findingAt(reports.get(key), provenance.finding)
    if (!evidence || evidence.reportHash !== provenance.reportHash || evidence.reviewedAt !== provenance.reviewedAt) {
      gaps.push({ code: 'history-confirmation-unavailable' })
      continue
    }
    history.set(evidence.reportHash + evidence.finding, evidence)
    if (rule.version !== version) continue
    if (!(Date.parse(rule.expires) > Date.now())) {
      gaps.push({ code: 'history-rule-expired' })
      continue
    }
    const statement = text(rule.rule, 450)
    if (!statement) continue
    rules.push({
      subject: text(rule.applies, 160), statement, value: '', scope: '',
      source: text(rule.source, 180), origin: 'confirmed-rule', revision: entry.id,
      expires: rule.expires, reportHash: evidence.reportHash, reviewedAt: evidence.reviewedAt,
      finding: evidence.finding,
    })
  }
  return { history: [...history.values()], rules }
}
