import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import type { Comparacao, Rodada } from '../../../contracts/performance.js'
import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { parseSummary } from '../../../tools/performance/k6.js'
import {
  chooseMeasure,
  pairStability,
  QUICK_TEST,
  stabilityOf,
  summarizePairs,
} from '../api/statistics.js'
import { verdictOf } from '../api/verdict.js'
import { withoutGenerated } from '../shared/diff.js'
import { insideFile } from './files.js'
import type { Problems } from './shape.js'

export interface IntegrityContext {
  /** Mission evidence folder. */
  folder: string
  erroMaximoPercentual: number
  problems: Problems
}

const metrics = [
  'respostas',
  'requisicoes_por_segundo',
  'erros_percentual',
  'conferencias_percentual',
  'descartadas',
  'mediana_ms',
  'p95_ms',
  'p99_ms',
  'maximo_ms',
] as const

const shown = (value: unknown) => JSON.stringify(value) ?? 'ausente'

/** A JSON object inside the evidence folder, or null. */
export async function readRecord(
  context: IntegrityContext,
  file: string,
): Promise<Record<string, unknown> | null> {
  const target = await insideFile(context.folder, file)
  if (target === null) return null
  try {
    const value: unknown = JSON.parse(await readFile(target, 'utf8'))
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

interface Compared {
  /** Values kept in the comparison. */
  found: object
  /** Values of the file they came from, named by `source`. */
  original: Record<string, unknown>
  source: string
}

function sameFields(
  context: IntegrityContext,
  where: string,
  { found, original, source }: Compared,
): void {
  for (const [name, value] of Object.entries(found))
    if (original[name] !== value)
      context.problems.add(
        where,
        `"${name}" é ${shown(value)} na comparação e ${shown(original[name])} em ${source}`,
      )
}

async function checkSummary(
  context: IntegrityContext,
  where: string,
  round: Rodada,
): Promise<void> {
  const file = `rodadas/${round.id}/resumo.json`
  if (round.resumo !== file) context.problems.add(where, `"resumo" deveria ser ${file}`)
  const value = await readRecord(context, file)
  let measured: Record<string, unknown>
  try {
    measured = { ...parseSummary(value) }
  } catch {
    context.problems.add(where, `resumo "${file}" não existe ou não é um resumo válido do k6`)
    return
  }
  const found = Object.fromEntries(metrics.map((name) => [name, round[name]]))
  sameFields(context, where, { found, original: measured, source: file })
  if (round.primeira_ms !== undefined)
    sameFields(context, where, {
      found: { primeira_ms: round.primeira_ms },
      original: value ?? {},
      source: file,
    })
}

/** A round of a comparison must be the one recorded on disk, with the numbers k6 wrote. */
export async function checkRound(
  context: IntegrityContext,
  where: string,
  round: Rodada,
): Promise<void> {
  const file = `rodadas/${round.id}/rodada.json`
  const saved = await readRecord(context, file)
  if (!saved) context.problems.add(where, `"${file}" não existe ou não pôde ser lido`)
  else sameFields(context, where, { found: round, original: saved, source: file })
  const log = `rodadas/${round.id}/${round.teste === QUICK_TEST ? 'chamadas' : 'k6'}.log`
  if (round.log !== log) context.problems.add(where, `"log" deveria ser ${log}`)
  await checkSummary(context, where, round)
}

/** Rounds on disk that belong to the comparison, so no pair can be quietly left out. */
async function savedPairRounds(folder: string, id: string): Promise<string[]> {
  const names = await readdir(path.join(folder, 'rodadas')).catch(() => [])
  const found: string[] = []
  for (const name of names) {
    if (!name.startsWith(`${id}-p`)) continue
    if (!/^\d+-(?:original|alterada)$/.test(name.slice(id.length + 2))) continue
    if ((await insideFile(folder, `rodadas/${name}/rodada.json`)) !== null) found.push(name)
  }
  return found
}

/** Check one pair and return the IDs its rounds must have. */
async function checkPair(
  context: IntegrityContext,
  comparison: Comparacao,
  index: number,
): Promise<string[]> {
  const where = `comparacoes/${comparison.id}.json`
  const pair = comparison.pares[index]
  if (!pair) return []
  const order = index % 2 ? 'alterada-original' : 'original-alterada'
  if (pair.ordem !== order)
    context.problems.add(where, `"pares[${index}].ordem" deveria ser ${order}`)
  const listed: string[] = []
  for (const arm of ['original', 'alterada'] as const) {
    const round = pair[arm]
    const at = `${where} par ${index + 1} (${arm})`
    const id = `${comparison.id}-p${index + 1}-${arm}`
    listed.push(id)
    if (round.id !== id) context.problems.add(at, `"id" deveria ser ${id}`)
    if (round.versao !== comparison[arm])
      context.problems.add(at, `"versao" deveria ser ${comparison[arm]}`)
    await checkRound(context, at, round)
  }
  return listed
}

async function checkPairs(context: IntegrityContext, comparison: Comparacao): Promise<void> {
  const listed = new Set<string>()
  for (const index of comparison.pares.keys())
    for (const id of await checkPair(context, comparison, index)) listed.add(id)
  for (const id of await savedPairRounds(context.folder, comparison.id))
    if (!listed.has(id))
      context.problems.add(
        `comparacoes/${comparison.id}.json`,
        `"pares" deixou de fora a rodada gravada ${id}`,
      )
}

async function stabilityRounds(folder: string, id: string) {
  const names = await readdir(path.join(folder, 'rodadas')).catch(() => [])
  const arms: Record<'a' | 'b', string[]> = { a: [], b: [] }
  for (const name of names) {
    if (!name.startsWith(`${id}-estab-`)) continue
    const arm = /^\d+([ab])$/.exec(name.slice(id.length + '-estab-'.length))?.[1]
    if (arm === 'a' || arm === 'b') arms[arm].push(name)
  }
  return arms
}

/** The noise of the environment is recomputed from its own rounds. */
async function checkStability(context: IntegrityContext, comparison: Comparacao): Promise<void> {
  const stored = comparison.estabilidade
  if (!stored) return
  const where = `comparacoes/${comparison.id}.json`
  if (comparison.medida_principal === 'mediana') {
    const original = { ...pairStability(comparison.pares) }
    sameFields(context, `${where} estabilidade`, { found: stored, original, source: 'pares' })
    return
  }
  const names = await stabilityRounds(context.folder, comparison.id)
  const load = async (ids: string[]) => {
    const rounds = await Promise.all(
      ids.map((id) => readRecord(context, `rodadas/${id}/rodada.json`)),
    )
    // type rationale: only the two percentiles and the response count are read below.
    return rounds.filter((round) => round !== null) as unknown as Rodada[]
  }
  const [first, second] = [await load(names.a), await load(names.b)]
  if (!first.length || !second.length) {
    context.problems.add(where, '"estabilidade" não tem as rodadas gravadas que a sustentam')
    return
  }
  const measured = stabilityOf(first, second, chooseMeasure([...first, ...second]))
  sameFields(context, `${where} estabilidade`, {
    found: stored,
    original: { ...measured },
    source: 'rodadas de estabilidade',
  })
}

/** A write is only proven when the diagnosis shows that it was a read after all. */
async function checkDeclaredRead(context: IntegrityContext, comparison: Comparacao): Promise<void> {
  if (!comparison.leitura_conferida) return
  for (const version of [comparison.original, comparison.alterada]) {
    const file = `diagnosticos/${comparison.id}-${version}.json`
    const saved = (await readRecord(context, file))?.requisicoes
    const declared = (Array.isArray(saved) ? saved.filter(isRecord) : []).filter(
      (item) => !String(item.requisicao).startsWith('GET '),
    )
    if (declared.length && declared.every((item) => item.sem_gravacao === true)) continue
    context.problems.add(
      `comparacoes/${comparison.id}.json`,
      `"leitura_conferida" não é o que ${file} registra`,
    )
  }
}

interface SqlTime {
  requisicao: string
  tempo: number
}

async function diagnosed(context: IntegrityContext, file: string): Promise<SqlTime[]> {
  const saved = (await readRecord(context, file))?.requisicoes
  return (Array.isArray(saved) ? saved.filter(isRecord) : []).map((item) => ({
    requisicao: String(item.requisicao),
    tempo: Number(item.tempo_sql_por_requisicao_ms),
  }))
}

/** The database time decides a verdict, so it must be the one written by the diagnosis. */
async function checkDatabaseTime(context: IntegrityContext, comparison: Comparacao): Promise<void> {
  const time = comparison.tempo_no_banco
  if (!time) return
  const file = (version: string) => `diagnosticos/${comparison.id}-${version}.json`
  const original = await diagnosed(context, file(comparison.original))
  const changed = await diagnosed(context, file(comparison.alterada))
  const recorded = (items: SqlTime[], value: number) =>
    items.some((item) => item.requisicao === time.requisicao && item.tempo === value)
  // The request is not a choice: among those both versions answered, it costs the original the most.
  const both = original.filter((item) =>
    changed.some((other) => other.requisicao === item.requisicao),
  )
  const costliest = both.every((item) => item.tempo <= time.original_ms)
  if (recorded(both, time.original_ms) && recorded(changed, time.alterada_ms) && costliest) return
  context.problems.add(
    `comparacoes/${comparison.id}.json`,
    `"tempo_no_banco" não é o que ${file('*')} registra. Se um comparar foi interrompido, repita-o até o fim`,
  )
}

/** Queries of the first call of each read, as the diagnosis of one version recorded them. */
async function firstCalls(context: IntegrityContext, file: string): Promise<[string, number][]> {
  const saved = (await readRecord(context, file))?.requisicoes
  return (Array.isArray(saved) ? saved.filter(isRecord) : []).flatMap(
    ({ requisicao, consultas_na_primeira_chamada: count }): [string, number][] =>
      typeof count === 'number' ? [[String(requisicao), count]] : [],
  )
}

/** Counts shown to the developer: the largest among the reads both versions answered. */
async function checkFirstCalls(context: IntegrityContext, comparison: Comparacao): Promise<void> {
  const first = comparison.consultas_na_primeira_chamada
  const quick = comparison.medida_principal === 'mediana'
  if (!first && !quick) return
  const file = (version: string) => `diagnosticos/${comparison.id}-${version}.json`
  const original = await firstCalls(context, file(comparison.original))
  const changed = await firstCalls(context, file(comparison.alterada))
  // A quick proof is judged by this count, so it cannot be quietly left out.
  if (!first && !(original.length && changed.length)) return
  const largest = (calls: [string, number][], other: [string, number][]) =>
    Math.max(
      ...calls.filter(([name]) => other.some(([same]) => same === name)).map(([, count]) => count),
    )
  if (
    largest(original, changed) === first?.original &&
    largest(changed, original) === first?.alterada
  )
    return
  context.problems.add(
    `comparacoes/${comparison.id}.json`,
    `"consultas_na_primeira_chamada" não é o que ${file('*')} registra`,
  )
}

async function exitCode(context: IntegrityContext, id: string): Promise<unknown> {
  return (await readRecord(context, `rodadas/${id}/execucao.json`))?.codigo
}

/** Same rule as the comparison command: only the latency target changed between versions. */
async function targetReached(context: IntegrityContext, comparison: Comparacao): Promise<boolean> {
  for (const { original, alterada } of comparison.pares) {
    const clean = [original, alterada].every(
      (round) => round.erros_percentual < 1 && (round.conferencias_percentual ?? 0) > 99,
    )
    const [before, after] = [
      await exitCode(context, original.id),
      await exitCode(context, alterada.id),
    ]
    if (!clean || typeof before !== 'number' || before === 0 || after !== 0) return false
  }
  return comparison.pares.length > 0
}

function checkResults(context: IntegrityContext, comparison: Comparacao, reached: boolean): void {
  const where = `comparacoes/${comparison.id}.json`
  const { pares, resumo, veredito } = comparison
  const measure = chooseMeasure(pares.flatMap((pair) => [pair.original, pair.alterada]))
  if (comparison.medida_principal !== measure)
    context.problems.add(where, `"medida_principal" deveria ser ${measure}`)
  const expected = summarizePairs(pares, measure)
  // type rationale: summarizePairs returns exactly the numeric fields of a stored summary.
  for (const [name, value] of Object.entries(expected) as [keyof typeof resumo, number][])
    if (Math.abs(resumo[name] - value) > 0.005)
      context.problems.add(where, `"resumo.${name}" é ${resumo[name]}, mas as rodadas dão ${value}`)
  const verdict = verdictOf(comparison, {
    erroMaximoPercentual: context.erroMaximoPercentual,
    metaAlcancada: reached,
  })
  if (veredito.situacao !== verdict.situacao)
    context.problems.add(
      where,
      `"veredito.situacao" é ${veredito.situacao}, mas os dados gravados dão ${verdict.situacao} (${verdict.motivos.join('; ')})`,
    )
  else if (JSON.stringify(veredito.motivos) !== JSON.stringify(verdict.motivos))
    context.problems.add(where, '"veredito.motivos" não é o que os dados gravados sustentam')
}

/** Refuse a comparison that no longer matches the rounds it was computed from. */
export async function checkIntegrity(
  context: IntegrityContext,
  comparison: Comparacao,
): Promise<void> {
  if (!comparison.pares.length) return
  await checkPairs(context, comparison)
  await checkStability(context, comparison)
  await checkDatabaseTime(context, comparison)
  await checkFirstCalls(context, comparison)
  await checkDeclaredRead(context, comparison)
  try {
    checkResults(context, comparison, await targetReached(context, comparison))
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    context.problems.add(
      `comparacoes/${comparison.id}.json`,
      `não foi possível recalcular: ${reason}`,
    )
  }
}

/** Diff generated by the comparison command, refused when its content changed. */
export async function loadChange(
  context: IntegrityContext,
  comparison: Pick<Comparacao, 'id' | 'mudanca'>,
  where = `comparacoes/${comparison.id}.json`,
): Promise<string | null> {
  const change = comparison.mudanca
  if (!change) return null
  const file = await insideFile(context.folder, change.arquivo)
  if (file === null) {
    context.problems.add(where, `"mudanca.arquivo": ${change.arquivo} não existe`)
    return null
  }
  const content = await readFile(file)
  if (digest(content) !== change.sha256)
    context.problems.add(where, `"mudanca.sha256" não confere com ${change.arquivo}`)
  return withoutGenerated(content.toString('utf8'))
}
