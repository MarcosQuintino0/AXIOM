import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { assessReviewContinuity, readReviewCheckpoint } from '../context/review-continuity.js'
import { currentReview } from '../context/review-verification.js'
import { isRecord, safeLabel } from '../context/safety.js'
import type { EvidenceGap, RepositoryEvidence } from '../contracts/evidence.js'
import { writeArtifact } from '../core/persistence/artifacts.js'
import { read, save } from '../core/persistence/json.js'
import { requireThat as check } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import { confirmed } from './lifecycle/evidence.js'
import { recheckedRetest } from './lifecycle/recheck.js'
import { sealed } from './review.js'

interface ReleaseAnalysis {
  changes?: { id: string; source: string; repository: string; status: string }[]
  provenance?: { repositories?: RepositoryEvidence[] }
  gaps?: EvidenceGap[]
}

interface ReleaseReview extends Record<string, unknown> {
  finding: string
  verdict: string
  reportHash: string
}

type ReleaseCategory = 'new' | 'changed' | 'fixed'

interface ReleaseNote {
  type: ReleaseCategory
  text: string
  finding?: string
  changes: string[]
  retest?: {
    version: string
    resultHash: string
    scope: 'original-comparison' | 'observed-transition'
  }
}

const label = (value: unknown) =>
  safeLabel(value, 650)
    .replace(/[\r\n]+/g, ' ')
    .trim()
const markdownText = (value: unknown) => label(value).replace(/[\\`*_[\]<>#|!]/g, (c) => '\\' + c)

interface ReleaseEvidence {
  ctx: RunContext
  version: string
  findings: readonly { id: string; title: string }[]
  reviews: readonly ReleaseReview[]
  changes: NonNullable<ReleaseAnalysis['changes']>
}

function confirmedFix(id: unknown, { ctx, version, findings, reviews }: ReleaseEvidence) {
  check(
    typeof id === 'string' &&
      /^F[1-9]\d*$/.test(id) &&
      findings.some((finding) => finding.id === id),
    'Informe um achado selado para a correção',
  )
  const review = reviews.findLast((item) => item.finding === id)
  check(
    review && review.reportHash === ctx.state.reportHash && review.verdict === 'confirmed',
    'Revisão confirmada obrigatória',
  )
  const folder = join(ctx.dir, 'bugs', id)
  const bug = read<{ finding: string; reportHash: string; history: unknown[] }>(
    join(folder, 'bug.json'),
  )
  check(bug.finding === id && bug.reportHash === ctx.state.reportHash, 'Chamado inválido')
  const retest = recheckedRetest(ctx, confirmed(ctx, id), folder, bug)
  check(retest.fixed.version === version, 'Reteste ausente para esta versão')
  const proof: ReleaseNote['retest'] = {
    version,
    resultHash: retest.verification.resultHash,
    scope: retest.effectRule ? 'observed-transition' : 'original-comparison',
  }
  return { finding: id, retest: proof }
}

function readEntry(entry: unknown, evidence: ReleaseEvidence): ReleaseNote {
  const { changes } = evidence
  check(isRecord(entry), 'Entrada de release inválida')
  const { type, text, changes: linkedChanges } = entry
  check(
    (type === 'new' || type === 'changed' || type === 'fixed') && label(text),
    'Entrada de release inválida',
  )
  check(
    Array.isArray(linkedChanges) &&
      linkedChanges.length &&
      linkedChanges.every(
        (key: unknown): key is string =>
          typeof key === 'string' && changes.some(({ id }) => id === key),
      ),
    'Associe alterações conhecidas',
  )
  if (type === 'fixed') {
    const fix = confirmedFix(entry.finding, evidence)
    return { type, text: label(text), ...fix, changes: [...new Set(linkedChanges)] }
  }
  return { type, text: label(text), changes: [...new Set(linkedChanges)] }
}

function outstandingFindings({ ctx, findings, reviews }: ReleaseEvidence, notes: ReleaseNote[]) {
  const outstanding = []
  for (const finding of findings) {
    if (notes.some((entry) => entry.finding === finding.id)) continue
    const latest = reviews.findLast(
      (item) => item.finding === finding.id && item.reportHash === ctx.state.reportHash,
    )
    const review =
      latest && currentReview(ctx.reviewEvidence, ctx.state, latest) ? latest : undefined
    if (review?.verdict !== 'refuted')
      outstanding.push({
        id: finding.id,
        title: label(finding.title),
        status:
          review?.verdict === 'confirmed' ? 'confirmado na versão investigada' : 'aguarda revisão',
      })
  }
  return outstanding
}

function ticketLabel(mission: RunContext['mission']) {
  return [mission.ticket?.id, mission.ticket?.title].filter(Boolean).map(label).join(' · ')
}

function buildDraft(ctx: RunContext, input: unknown) {
  const { state, dir, mission } = ctx
  const analysis: ReleaseAnalysis | undefined = state.analysis
  check(analysis, 'Execute impact antes de gerar notas')
  const changes = analysis.changes ?? []
  const reviews = assessReviewContinuity(
    existsSync(join(dir, 'reviews.json')) ? read<ReleaseReview[]>(join(dir, 'reviews.json')) : [],
    readReviewCheckpoint(dir),
  ).accepted
  check(isRecord(input), 'Entrada de release inválida')
  const version = label(input.version ?? mission.version ?? 'sem versão')
  const report = state.closed ? sealed(ctx) : null
  const findings: { id: string; title: string }[] = report?.findings ?? []
  const entries = input.entries ?? []
  check(Array.isArray(entries), 'Entrada de release inválida')
  const evidence = { ctx, version, findings, reviews, changes }
  const notes = entries.map((entry: unknown) => readEntry(entry, evidence))
  const outstanding = outstandingFindings(evidence, notes)
  const ticket = ticketLabel(mission)
  const technical = changes.map((change) => ({
    id: change.id,
    source: label(change.source),
    repository: label(change.repository),
    status: label(change.status),
  }))
  return {
    schema: 1,
    status: 'draft',
    version,
    ticket,
    entries: notes,
    changes: technical,
    revisions: analysis.provenance?.repositories ?? [],
    outstanding,
    gaps: (analysis.gaps ?? []).map((gap) => label(gap.code)),
  }
}

type ReleaseDraft = ReturnType<typeof buildDraft>

function renderEntry(entry: ReleaseNote) {
  const references = [entry.finding, ...entry.changes].filter(Boolean).map(markdownText).join(', ')
  const line = '- ' + markdownText(entry.text) + ' (' + references + ')'
  if (!entry.retest) return line
  const scope =
    entry.retest.scope === 'observed-transition'
      ? 'comparação e efeito observado com atribuição informada pelo integrador'
      : 'apenas a comparação original'
  return (
    line +
    ' · Reteste ' +
    markdownText(entry.retest.version) +
    ' · ' +
    scope +
    ' · SHA-256 ' +
    markdownText(entry.retest.resultHash)
  )
}

function renderEntries(notes: ReleaseNote[]) {
  const lines: string[] = []
  const titles = { new: 'Novidades', changed: 'Alterações', fixed: 'Correções' }
  for (const [key, title] of Object.entries(titles)) {
    const entries = notes.filter((entry) => entry.type === key)
    if (entries.length) lines.push('## ' + title, '', ...entries.map(renderEntry), '')
  }
  if (!notes.length)
    lines.push(
      'Ainda faltam descrições do efeito para o usuário. As alterações técnicas estão listadas abaixo.',
      '',
    )
  return lines
}

function renderChange(change: ReleaseDraft['changes'][number]) {
  const location = [change.id, change.repository, change.source].map(markdownText).join(' · ')
  return '- ' + location + ' (' + markdownText(change.status) + ')'
}

function renderMarkdown(doc: ReleaseDraft) {
  const { version, ticket, entries: notes, outstanding, changes: technical } = doc
  const lines = [
    '# Notas da versão ' + markdownText(version),
    '',
    'Rascunho local para revisão editorial. Nenhuma publicação foi feita.',
    '',
  ]
  if (ticket) lines.push('## Demanda relacionada', '', markdownText(ticket), '')
  lines.push(...renderEntries(notes))
  if (outstanding.length)
    lines.push(
      '## Pontos de atenção na versão investigada',
      '',
      ...outstanding.map(
        (finding) =>
          '- ' +
          markdownText(finding.id) +
          ' · ' +
          markdownText(finding.title) +
          ' (' +
          finding.status +
          ')',
      ),
      '',
    )
  lines.push('## Alterações técnicas', '', ...technical.map(renderChange))
  if (!technical.length) lines.push('Nenhum arquivo alterado identificado no intervalo informado.')
  for (const repo of doc.revisions)
    lines.push(
      '',
      'Revisão ' +
        markdownText(repo.repository) +
        ' · ' +
        markdownText(repo.base) +
        ' → ' +
        markdownText(repo.head),
    )
  if (doc.gaps.length)
    lines.push('', '## Limitações', '', ...doc.gaps.map((gap) => '- ' + markdownText(gap)))
  return lines.join('\n') + '\n'
}

/** Draft local release notes from approved functional evidence. */
export function release(ctx: RunContext, input: unknown = {}) {
  const { dir } = ctx
  const doc = buildDraft(ctx, input)
  writeArtifact(join(dir, 'release.md'), renderMarkdown(doc))
  save(join(dir, 'release.json'), doc)
  return doc
}
