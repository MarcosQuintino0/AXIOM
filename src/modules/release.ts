import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { EvidenceGap, RepositoryEvidence } from '../context/evidence-types.js'
import { isRecord, safeLabel } from '../context/safety.js'
import { writeArtifact } from '../core/persistence/artifacts.js'
import { read, save } from '../core/persistence/json.js'
import { requireThat as check } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import { verifiedRetest } from './lifecycle.js'
import { sealed } from './review.js'

interface ReleaseAnalysis {
  changes?: { id: string; source: string; repository: string; status: string }[]
  provenance?: { repositories?: RepositoryEvidence[] }
  gaps?: EvidenceGap[]
}

interface ReleaseReview {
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
}

const label = (v: unknown) =>
  safeLabel(v, 650)
    .replace(/[\r\n]+/g, ' ')
    .trim()
const md = (v: unknown) => label(v).replace(/[\\`*_[\]<>#|!]/g, (c) => '\\' + c)
function confirmedFix(
  id: unknown,
  ctx: RunContext,
  version: string,
  findings: readonly { id: string }[],
  reviews: readonly ReleaseReview[],
): string {
  check(
    typeof id === 'string' && /^F[1-9]\d*$/.test(id) && findings.some((f) => f.id === id),
    'Informe um achado selado para a correção',
  )
  const review = reviews.findLast((r) => r.finding === id)
  check(
    review && review.reportHash === ctx.state.reportHash && review.verdict === 'confirmed',
    'Revisão confirmada obrigatória',
  )
  const folder = join(ctx.dir, 'bugs', id),
    bug = read<{ finding: string; reportHash: string; history: unknown[] }>(
      join(folder, 'bug.json'),
    )
  check(bug.finding === id && bug.reportHash === ctx.state.reportHash, 'Chamado inválido')
  check(verifiedRetest(folder, bug).fixed.version === version, 'Reteste ausente para esta versão')
  return id
}

/** Draft local release notes from approved functional evidence. */
export function release(ctx: RunContext, input: unknown = {}) {
  const { state: s, dir, mission: m } = ctx
  const analysis: ReleaseAnalysis | undefined = s.analysis
  check(analysis, 'Execute impact antes de gerar notas')
  const changes = analysis.changes ?? []
  const titles = { new: 'Novidades', changed: 'Alterações', fixed: 'Correções' }
  const reviews = existsSync(join(dir, 'reviews.json'))
    ? read<ReleaseReview[]>(join(dir, 'reviews.json'))
    : []
  check(isRecord(input), 'Entrada de release inválida')
  const version = label(input.version ?? m.version ?? 'sem versão')
  const report = s.closed ? sealed(ctx) : null
  const findings: { id: string; title: string }[] = report?.findings ?? []
  const entries = input.entries ?? []
  check(Array.isArray(entries), 'Entrada de release inválida')
  const notes = entries.map((entry: unknown): ReleaseNote => {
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
      const id = confirmedFix(entry.finding, ctx, version, findings, reviews)
      return { type, text: label(text), finding: id, changes: [...new Set(linkedChanges)] }
    }
    return { type, text: label(text), changes: [...new Set(linkedChanges)] }
  })
  const outstanding = []
  for (const finding of findings) {
    if (notes.some((n) => n.finding === finding.id)) continue
    const review = reviews.findLast(
      (r) => r.finding === finding.id && r.reportHash === s.reportHash,
    )
    if (review?.verdict !== 'refuted')
      outstanding.push({
        id: finding.id,
        title: label(finding.title),
        status:
          review?.verdict === 'confirmed' ? 'confirmado na versão investigada' : 'aguarda revisão',
      })
  }
  const ticket = [m.ticket?.id, m.ticket?.title].filter(Boolean).map(label).join(' · ')
  const technical = changes.map((c) => ({
    id: c.id,
    source: label(c.source),
    repository: label(c.repository),
    status: label(c.status),
  }))
  const doc = {
    schema: 1,
    status: 'draft',
    version,
    ticket,
    entries: notes,
    changes: technical,
    revisions: analysis.provenance?.repositories ?? [],
    outstanding,
    gaps: (analysis.gaps ?? []).map((g) => label(g.code)),
  }
  const lines = [
    '# Notas da versão ' + md(version),
    '',
    'Rascunho local para revisão editorial. Nenhuma publicação foi feita.',
    '',
  ]
  if (ticket) lines.push('## Demanda relacionada', '', md(ticket), '')
  for (const [key, title] of Object.entries(titles)) {
    const entries = notes.filter((n) => n.type === key)
    if (entries.length)
      lines.push(
        '## ' + title,
        '',
        ...entries.map(
          (n) =>
            '- ' +
            md(n.text) +
            ' (' +
            [n.finding, ...n.changes].filter(Boolean).map(md).join(', ') +
            ')',
        ),
        '',
      )
  }
  if (!notes.length)
    lines.push(
      'Ainda faltam descrições do efeito para o usuário. As alterações técnicas estão listadas abaixo.',
      '',
    )
  if (outstanding.length)
    lines.push(
      '## Pontos de atenção na versão investigada',
      '',
      ...outstanding.map((f) => '- ' + md(f.id) + ' · ' + md(f.title) + ' (' + f.status + ')'),
      '',
    )
  lines.push(
    '## Alterações técnicas',
    '',
    ...technical.map(
      (c) =>
        '- ' +
        md(c.id) +
        ' · ' +
        md(c.repository) +
        ' · ' +
        md(c.source) +
        ' (' +
        md(c.status) +
        ')',
    ),
  )
  if (!technical.length) lines.push('Nenhum arquivo alterado identificado no intervalo informado.')
  for (const repo of doc.revisions)
    lines.push('', 'Revisão ' + md(repo.repository) + ' · ' + md(repo.base) + ' → ' + md(repo.head))
  if (doc.gaps.length) lines.push('', '## Limitações', '', ...doc.gaps.map((g) => '- ' + md(g)))
  writeArtifact(join(dir, 'release.md'), lines.join('\n') + '\n')
  save(join(dir, 'release.json'), doc)
  return doc
}
