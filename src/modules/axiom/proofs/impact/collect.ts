/* Cross the authorized difference, code and documents of one version with the ticket. */
import { resolveRef, verifyGitDirectory } from '../../../../context/git.js'
import { impact } from '../../../../context/impact.js'
import type { ImpactEvidence } from '../../../../context/impact-types.js'
import { boundedText, redact, safeLabel, scopedPath } from '../../../../context/safety.js'
import type { Rule, TicketSpec } from '../../missions/model.js'
import type {
  Excerpt,
  ImpactDossier,
  RuleMention,
  SourceChange,
  SourceGap,
  SourceReach,
  SourceRisk,
} from './model.js'
import type { VersionSources } from './profile.js'
import { gapOf, links } from './wording.js'

type Analysis = Awaited<ReturnType<typeof impact>>
export type Findings = Pick<
  ImpactDossier,
  'repositories' | 'files' | 'changes' | 'reaches' | 'risks' | 'rules' | 'gaps'
>

const SOURCE_BYTES = 256 * 1024
const LINE = 160
const most = { reaches: 40, risks: 20, mentions: 6, excerpts: 3, names: 12 }

const statuses = new Map<string, SourceChange['status']>([
  ['A', 'added'],
  ['D', 'removed'],
])

const excerptsOf = (evidence: ImpactEvidence[]): Excerpt[] =>
  evidence
    .slice(0, most.excerpts)
    .map(({ source, line, version, text }) => ({ source, line, version, text }))

const contentOf = async (folder: string, source: string) =>
  redact(await boundedText(await scopedPath(folder, source), SOURCE_BYTES)).split(/\r\n?|\n/)

/** A repository with a remote may be a real clone, so it is refused before any other read. */
export async function hasRemote(folder: string, { repositories }: VersionSources) {
  for (const { path } of repositories) {
    const directory = await verifyGitDirectory(folder, path)
    const config = await boundedText(await scopedPath(directory, 'config'), 64 * 1024)
    if (/^\uFEFF?\s*\[\s*remote\b/im.test(config)) return true
  }
  return false
}

function namesOf({ nodes }: Analysis) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return {
    label: (id: string) => safeLabel(byId.get(id)?.label, 2 * LINE) || 'item sem nome',
    fileKind: (id: string): SourceReach['kind'] | undefined => {
      const kind = byId.get(id)?.kind
      return kind === 'file' || kind === 'document' || kind === 'test' ? kind : undefined
    },
  }
}
type Names = ReturnType<typeof namesOf>

const changesOf = ({ changes }: Analysis, { label }: Names): SourceChange[] =>
  changes.map((change) => ({
    source: change.source,
    repository: change.repository,
    layer: change.layer,
    status: statuses.get(change.status) ?? 'changed',
    added: change.lineCounts.addedObserved,
    removed: change.lineCounts.removedObserved,
    symbols: change.symbols.slice(0, most.names).map(label),
    evidence: excerptsOf(change.evidence),
  }))

/** Files that a change may reach, with every connection of the path. Direct ones come first. */
function reachesOf({ impactPaths, edges, changes }: Analysis, names: Names): SourceReach[] {
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]))
  const origin = new Map(changes.map((change) => [change.id, change.source]))
  const reaches = impactPaths.flatMap((path): SourceReach[] => {
    const change = origin.get(path.change)
    const kind = names.fileKind(path.target)
    if (!change || !kind) return []
    const steps = path.edges.flatMap((id) => edgeById.get(id) ?? [])
    const through = steps.slice(0, -1).some((edge) => names.fileKind(edge.to))
    return [
      {
        change,
        target: names.label(path.target),
        kind,
        reach: through ? 'indirect' : 'direct',
        via: steps.map((edge) => ({
          from: names.label(edge.from),
          link: links[edge.kind],
          to: names.label(edge.to),
        })),
        evidence: steps.flatMap((edge) => excerptsOf(edge.evidence)).slice(0, 2 * most.excerpts),
      },
    ]
  })
  const of = (reach: SourceReach['reach']) => reaches.filter((entry) => entry.reach === reach)
  return [...of('direct'), ...of('indirect')]
}

function risksOf({ risks, changes }: Analysis, { label }: Names): SourceRisk[] {
  const origin = new Map(changes.map((change) => [change.id, change.source]))
  return risks.flatMap((risk): SourceRisk[] => {
    const change = origin.get(risk.changes[0])
    if (!change) return []
    const { title, priority } = risk
    const affected = risk.affected.map(label)
    return [{ title, priority, change, affected, evidence: excerptsOf(risk.evidence) }]
  })
}

/** Lines of one source that name a rule. `FIN-01` is never found inside of `FIN-018`. */
const namedIn = (id: string, source: string, lines: string[]): Excerpt[] =>
  lines.flatMap((line, index): Excerpt[] => {
    const text = safeLabel(line.trim(), LINE)
    const named = line.split(/[^\w-]+/).includes(id)
    return named ? [{ source, line: index + 1, version: 'workspace', text }] : []
  })

/** Read the sources again, because the analysis returns only their connections. */
async function readContents(folder: string, sources: string[]) {
  const contents = new Map<string, string[]>()
  for (const source of new Set(sources)) {
    const lines = await contentOf(folder, source).catch(() => undefined)
    if (lines) contents.set(source, lines)
  }
  return contents
}

/** Changed files whose lines in the folder are not the lines of the commit of the version. */
function driftOf({ changes }: Analysis, contents: Map<string, string[]>): SourceGap[] {
  const differs = (evidence: ImpactEvidence) => {
    const line = contents.get(evidence.source)?.[evidence.line - 1]
    return line === undefined || safeLabel(line.trim(), LINE) !== evidence.text
  }
  return changes
    .filter((change) => change.evidence.some((item) => item.version === 'head' && differs(item)))
    .map((change) => gapOf('source-differs', change.source))
}

/** The connections come from the folder, so it must be at the commit of the version. */
async function headGaps(folder: string, { repositories }: VersionSources): Promise<SourceGap[]> {
  const gaps: SourceGap[] = []
  for (const { name, path, head } of repositories) {
    const current = await verifyGitDirectory(folder, path)
      .then((directory) => resolveRef(directory, 'HEAD'))
      .catch(() => '')
    if (current !== head) gaps.push(gapOf('folder-not-at-head', name))
  }
  return gaps
}

function clip(findings: Findings): Findings {
  const { reaches, risks, gaps } = findings
  if (reaches.length <= most.reaches && risks.length <= most.risks) return findings
  return {
    ...findings,
    reaches: reaches.slice(0, most.reaches),
    risks: risks.slice(0, most.risks),
    gaps: [...gaps, gapOf('dossier-clipped')],
  }
}

/** Read one authorized version. Every source and commit comes from the profile. */
export async function collect(
  folder: string,
  sources: VersionSources,
  { ticket, rules }: { ticket: TicketSpec; rules: Rule[] },
): Promise<Findings> {
  const { title, description, criteria } = ticket
  const mission = {
    mode: 'ticket',
    ticket: { title, description, acceptanceCriteria: criteria },
    repositories: sources.repositories,
    documents: sources.documents,
    sources: sources.sources,
  }
  const analysis = await impact(
    { root: folder, mission },
    rules.map((rule) => rule.title).join(' '),
  )
  const names = namesOf(analysis)
  const read = analysis.provenance.files.map(({ source }) => source)
  const contents = await readContents(folder, [
    ...read,
    ...analysis.changes.map((change) => change.source),
  ])
  return clip({
    repositories: analysis.provenance.repositories.map(({ repository, path, base, head }) => ({
      name: repository,
      path,
      base,
      head,
    })),
    files: analysis.provenance.files.map(({ source, kind, sha256 }) => ({ source, kind, sha256 })),
    changes: changesOf(analysis, names),
    reaches: reachesOf(analysis, names),
    risks: risksOf(analysis, names),
    rules: rules.map(({ id, title: name, state }): RuleMention => {
      const mentions = read.flatMap((source) => namedIn(id, source, contents.get(source) ?? []))
      return { id, title: name, state, mentions: mentions.slice(0, most.mentions) }
    }),
    gaps: [
      ...analysis.gaps.map(({ code, source }) => gapOf(code, source)),
      ...(await headGaps(folder, sources)),
      ...driftOf(analysis, contents),
    ],
  })
}
