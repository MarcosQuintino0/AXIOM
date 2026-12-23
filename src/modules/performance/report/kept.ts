import type { AchadosFile, Comparacao, Rodada } from '../../../contracts/performance.js'
import { BASELINE_VERSION } from '../mission.js'
import { insideFile } from './files.js'
import { checkIntegrity, checkRound, type IntegrityContext, readRecord } from './integrity.js'
import { measurePair } from './numbers.js'
import { readComparison } from './read.js'

type Item = AchadosFile['sem_recomendacao'][number]

/** An API analysed without a recommendation, with its current time when the analysis cites it. */
export type KeptApi = Item & {
  /** p95 of the current code; null when no cited round or comparison recorded it. */
  p95AtualMs: number | null
}

const roundFile = /^rodadas\/([^/\\]+)\/rodada\.json$/
const comparisonFile = /^comparacoes\/([^/\\]+)\.json$/
const comparisonRound = /^(.+)-(?:p\d+-(?:original|alterada)|estab-\d+[ab])$/

/** Method and path only, so that a note or a query does not make the same API look different. */
const endpoint = (api: string) =>
  api
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\?\S*/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')

interface Cited {
  context: IntegrityContext
  item: Item
  reference: string
}

const where = ({ item }: Cited) => `sem_recomendacao ${item.api}`

function refuse(cited: Cited, reason: string): null {
  cited.context.problems.add(where(cited), reason)
  return null
}

function sameApi(cited: Cited, api: unknown): boolean {
  const { item, reference } = cited
  if (typeof api !== 'string' || endpoint(api) === endpoint(item.api)) return true
  refuse(cited, `"${reference}" mede "${api}", não "${item.api}"`)
  return false
}

const changedCode = (cited: Cited, version: unknown) =>
  refuse(
    cited,
    `"${cited.reference}" é da versão "${String(version)}"; o tempo de uma API mantida vem do código atual ("${BASELINE_VERSION}")`,
  )

/** p95 of one cited round, checked like the rounds of a comparison. */
async function roundTime(cited: Cited, id: string): Promise<number | null> {
  const { context, reference } = cited
  const saved = await readRecord(context, reference)
  if (!saved) return refuse(cited, `"${reference}" não existe ou não pôde ser lido`)
  if (saved.versao !== BASELINE_VERSION) return changedCode(cited, saved.versao)
  if (saved.id !== id) return refuse(cited, `"id" de ${reference} deveria ser ${id}`)
  const owner = comparisonRound.exec(id)?.[1]
  const measured = owner && (await readRecord(context, `comparacoes/${owner}.json`))?.api
  if (!sameApi(cited, measured)) return null
  // type rationale: checkRound compares every number read here with the k6 summary.
  const round = saved as unknown as Rodada
  await checkRound(context, where(cited), round)
  if (round.erros_percentual <= context.erroMaximoPercentual) return round.p95_ms
  return refuse(
    cited,
    `"${reference}" teve ${round.erros_percentual}% de erros, acima do limite de ${context.erroMaximoPercentual}%`,
  )
}

async function checkedComparison(cited: Cited, id: string): Promise<Comparacao | null> {
  const { context, reference } = cited
  const file = await insideFile(context.folder, reference)
  if (file === null) return refuse(cited, `"${reference}" não existe`)
  const known = context.problems.list.length
  const comparison = await readComparison(file, id, context.problems)
  if (!comparison || context.problems.list.length > known) return null
  await checkIntegrity(context, comparison)
  return comparison
}

/** p95 of the original version in a cited comparison of the same API. */
async function comparisonTime(cited: Cited, id: string): Promise<number | null> {
  const comparison = await checkedComparison(cited, id)
  if (!comparison || !sameApi(cited, comparison.api)) return null
  if (comparison.original !== BASELINE_VERSION) return changedCode(cited, comparison.original)
  return comparison.pares.length ? measurePair(comparison, 'p95').before : null
}

async function referenceTime(cited: Cited): Promise<number | null> {
  const round = roundFile.exec(cited.reference)?.[1]
  if (round) return roundTime(cited, round)
  const comparison = comparisonFile.exec(cited.reference)?.[1]
  return comparison ? comparisonTime(cited, comparison) : null
}

/** Read the current time of each kept API from the evidence it already cites. */
export async function loadKept(
  context: IntegrityContext,
  items: AchadosFile['sem_recomendacao'],
): Promise<KeptApi[]> {
  const kept: KeptApi[] = []
  for (const item of items) {
    let time: number | null = null
    for (const reference of item.evidencias) {
      const found = await referenceTime({ context, item, reference })
      time ??= found
    }
    kept.push({ ...item, p95AtualMs: time })
  }
  return kept
}
