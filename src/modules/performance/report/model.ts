import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { Achado, AchadosFile, Comparacao, Situacao } from '../../../contracts/performance.js'
import { isRecord } from '../../../contracts/record.js'
import { maskSecrets } from '../../security/mask.js'
import type { LoadedPerformanceMission } from '../mission.js'
import { type Attachment, loadAttachment, loadLog } from './attachments.js'
import { checkClaims } from './claims.js'
import { parseComparison } from './comparison.js'
import { checkEvidence } from './evidence.js'
import { insideFile } from './files.js'
import { parseFindings } from './findings.js'
import { Problems, ReportError } from './shape.js'

export type Status = Situacao | 'hipotese'

export interface ReportFinding {
  achado: Achado
  comparacao: Comparacao | null
  situacao: Status
  /** Only proven improvements become tickets. */
  chamado: boolean
  /** Agent files cited as evidence, by evidence ID. */
  anexos: ReadonlyMap<string, Attachment>
}

export interface ReportModel {
  produto: string
  versoes: Record<string, string>
  achados: ReportFinding[]
  sem_recomendacao: AchadosFile['sem_recomendacao']
  limites: string[]
  /** Masked excerpt of each round log, by log path. */
  logs: ReadonlyMap<string, string>
}

async function readJson(file: string, where: string, problems: Problems): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'não é um JSON válido' : 'não pôde ser lido'
    problems.add(where, reason)
    return undefined
  }
}

async function loadComparison(
  folder: string,
  achado: Achado,
  problems: Problems,
): Promise<Comparacao | null> {
  const id = achado.comparacao
  if (!id) return null
  const file = await insideFile(folder, `comparacoes/${id}.json`)
  if (file === null) {
    problems.add(achado.id, `a comparação "${id}" não existe em comparacoes/`)
    return null
  }
  const where = `comparacoes/${id}.json`
  const value = await readJson(file, where, problems)
  if (value === undefined) return null
  const comparison = parseComparison(value, where, problems)
  if (comparison.id !== id) problems.add(where, `o id dentro do arquivo não é "${id}"`)
  if (comparison.api !== achado.api)
    problems.add(achado.id, `a comparação mede "${comparison.api}", não "${achado.api}"`)
  return comparison
}

async function loadLogs(
  folder: string,
  comparisons: Iterable<Comparacao>,
  problems: Problems,
): Promise<Map<string, string>> {
  const logs = new Map<string, string>()
  for (const comparison of comparisons) {
    for (const round of comparison.pares.flatMap((pair) => [pair.original, pair.alterada])) {
      const excerpt = await loadLog(folder, round.log)
      if (excerpt === null) problems.add(comparison.id, `log "${round.log}" não existe`)
      else logs.set(round.log, excerpt)
      if ((await insideFile(folder, round.resumo)) === null)
        problems.add(comparison.id, `resumo "${round.resumo}" não existe`)
    }
  }
  return logs
}

/** Mask secrets in every text shown to people, keeping the paths used to open files. */
function masker(loaded: LoadedPerformanceMission): <Value>(value: Value) => Value {
  const secrets = (loaded.mission.segredos_k6 ?? [])
    .map((name) => process.env[name] ?? '')
    .filter((value) => value.length >= 4)
  const text = (value: string) =>
    secrets.reduce((result, secret) => result.replaceAll(secret, '****'), maskSecrets(value))
  const walk = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') return key === 'log' || key === 'resumo' ? value : text(value)
    if (Array.isArray(value)) return value.map((item: unknown) => walk(item, key))
    if (!isRecord(value)) return value
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, walk(item, name)]))
  }
  // type rationale: walk keeps the shape of the value and only rewrites its strings.
  return <Value>(value: Value) => walk(value, '') as Value
}

async function assemble(
  loaded: LoadedPerformanceMission,
  findings: AchadosFile,
  comparisons: ReadonlyMap<string, Comparacao>,
  logs: ReadonlyMap<string, string>,
): Promise<ReportModel> {
  const mask = masker(loaded)
  const achados: ReportFinding[] = []
  for (const original of findings.achados) {
    const found = comparisons.get(original.comparacao ?? '') ?? null
    const anexos = new Map<string, Attachment>()
    for (const item of original.evidencias)
      if (item.tipo === 'arquivo')
        anexos.set(item.id, mask(await loadAttachment(loaded.dir, item.arquivo)))
    const situacao = found?.veredito.situacao ?? 'hipotese'
    achados.push({
      achado: mask(original),
      comparacao: mask(found),
      situacao,
      chamado: situacao === 'comprovado',
      anexos,
    })
  }
  return {
    produto: loaded.mission.produto,
    versoes: mask(
      Object.fromEntries(
        Object.entries(loaded.mission.versoes).map(([name, item]) => [name, item.descricao]),
      ),
    ),
    achados,
    sem_recomendacao: mask(findings.sem_recomendacao),
    limites: mask(findings.limites),
    logs: new Map([...logs].map(([file, excerpt]) => [file, mask(excerpt)])),
  }
}

/** Load and validate everything the reports use; throws with the complete problem list. */
export async function loadModel(
  loaded: LoadedPerformanceMission,
  findingsPath: string,
): Promise<ReportModel> {
  const problems = new Problems()
  const file = path.resolve(loaded.cwd, findingsPath)
  const value = await readJson(file, 'achados.json', problems)
  if (value === undefined) throw new ReportError(problems.list)
  const findings = parseFindings(value, problems)
  // Later checks read files named by the findings, so the shape must be right first.
  if (problems.list.length) throw new ReportError(problems.list)
  const comparisons = new Map<string, Comparacao>()
  for (const achado of findings.achados) {
    const comparison = await loadComparison(loaded.dir, achado, problems)
    if (comparison) comparisons.set(comparison.id, comparison)
  }
  await checkEvidence({ sources: loaded.sources, folder: loaded.dir }, findings, problems)
  if (problems.list.length) throw new ReportError(problems.list)
  const logs = await loadLogs(loaded.dir, comparisons.values(), problems)
  checkClaims(findings, comparisons, problems)
  if (problems.list.length) throw new ReportError(problems.list)
  return assemble(loaded, findings, comparisons, logs)
}
