import type { AchadosFile, Comparacao, Rodada } from '../../../contracts/performance.js'
import { QUICK_TEST } from '../api/statistics.js'
import { BASELINE_VERSION } from '../shared/mission.js'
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
  /** Evidence that is not the current time; it only matters when nothing else gives the time. */
  aside: string[]
}

const where = ({ item }: Pick<Cited, 'item'>) => `sem_recomendacao ${item.api}`

function refuse(cited: Cited, reason: string): null {
  cited.context.problems.add(where(cited), reason)
  return null
}

function sameApi(cited: Cited, api: unknown): boolean {
  const { item, reference } = cited
  if (typeof api !== 'string' || endpoint(api) === endpoint(item.api)) return true
  cited.aside.push(`"${reference}" mede "${api}", não "${item.api}"`)
  return false
}

function changedCode(cited: Cited, version: unknown): null {
  cited.aside.push(
    `"${cited.reference}" é da versão "${String(version)}"; o tempo de uma API mantida vem do código atual ("${BASELINE_VERSION}")`,
  )
  return null
}

/** A time taken from failed calls is not the time of the API. */
function withinErrors(cited: Cited, percent: number): boolean {
  const limit = cited.context.erroMaximoPercentual
  if (percent <= limit) return true
  refuse(cited, `"${cited.reference}" teve ${percent}% de erros, acima do limite de ${limit}%`)
  return false
}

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
  // A quick round has too few calls to tell the p95 shown for a kept API.
  if (round.teste === QUICK_TEST) return null
  return withinErrors(cited, round.erros_percentual) ? round.p95_ms : null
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
  if (!comparison.pares.length || comparison.medida_principal === 'mediana') return null
  const errors = Math.max(...comparison.pares.map((pair) => pair.original.erros_percentual))
  return withinErrors(cited, errors) ? measurePair(comparison, 'p95').before : null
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
    const aside: string[] = []
    for (const reference of item.evidencias) {
      const found = await referenceTime({ context, item, reference, aside })
      time ??= found
    }
    if (time === null) for (const reason of aside) context.problems.add(where({ item }), reason)
    kept.push({ ...item, p95AtualMs: time })
  }
  return kept
}
