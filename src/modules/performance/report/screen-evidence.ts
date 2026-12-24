import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import type { ComparacaoDeTela, RodadaDeTela } from '../../../contracts/screen-compare.js'
import { medidasDeTela } from '../../../contracts/screen-compare.js'
import type {
  DivisaoDoTempo,
  TipoDeVisita,
  VisitaMedida,
} from '../../../contracts/screen-measure.js'
import { newLoadOf } from '../joint/load.js'
import { failedRoutes } from '../screen/compare/failures.js'
import { type Arms, measureLines } from '../screen/compare/measures.js'
import { judgeScreen, stabilityOf, summarizeScreenPairs } from '../screen/compare/verdict.js'
import { medianMetrics, medianSplit } from '../screen/measure/metrics.js'
import { insideFile } from './files.js'
import { type IntegrityContext, loadChange } from './integrity.js'
import { readJson } from './read.js'
import { callCounts, type Calls } from './screen-calls.js'
import { Problems } from './shape.js'

export const SCREEN_FOLDER = 'comparacoes-de-tela'
const kinds: readonly TipoDeVisita[] = ['primeira', 'retorno']
type Side = 'original' | 'alterada'

/** A screen comparison that still matches the visits it was computed from. */
export interface ScreenEvidence {
  comparison: ComparacaoDeTela
  /** Where the time of a typical visit went, by version and kind of visit. */
  split: Record<Side, Record<TipoDeVisita, DivisaoDoTempo | null>>
  diff: string
  /** Calls to the server while the screen opens, from the measured visits. */
  calls: Calls
  /** Routes that receive more calls with the change. */
  rotas: string[]
}

export interface ScreenContext {
  folder: string
  /** Frontend versions declared by the mission. */
  versions: ReadonlySet<string>
  problems: Problems
}

/** Values as they are after being written to and read from a JSON file. */
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const same = (left: unknown, right: unknown) => isDeepStrictEqual(stored(left), stored(right))

export interface Check {
  context: ScreenContext
  where: string
  id: string
  /** Evidence folder of this kind of comparison. */
  root: string
  visits: Map<string, VisitaMedida[]>
}

const differs = ({ context, where }: Check, message: string) => context.problems.add(where, message)

/** The medians of a round must be those of the visits saved in its own folder. */
export async function checkRound(check: Check, round: RodadaDeTela, name: string): Promise<void> {
  const folder = `${check.root}/${check.id}/${name}`
  if (round.pasta !== folder) differs(check, `"pasta" da rodada ${name} deveria ser ${folder}`)
  const file = await insideFile(check.context.folder, `${folder}/visitas.json`)
  const value = file && (await readJson(file, `${folder}/visitas.json`, check.context.problems))
  if (!Array.isArray(value)) return differs(check, `as visitas de ${name} não foram gravadas`)
  // type rationale: medians below only read numbers, and any mismatch refuses the comparison.
  const visits = value as VisitaMedida[]
  check.visits.set(name, visits)
  for (const kind of kinds) {
    const own = visits.filter((visit) => visit.tipo === kind).map((visit) => visit.medidas)
    if (!own.length || !same(round.medidas[kind], medianMetrics(own)))
      differs(check, `os números da rodada ${name} (${kind}) não são os das visitas gravadas`)
  }
  if (!same(round.falhas ?? {}, failedRoutes(visits)))
    differs(check, `as chamadas com erro da rodada ${name} não são as das visitas gravadas`)
}

/** Every measured round on disk must take part, so none can be quietly left out. */
export async function checkComplete(check: Check): Promise<void> {
  const root = path.join(check.context.folder, check.root, check.id)
  for (const name of await readdir(root).catch(() => [])) {
    if (!/^(?:par|estab)-/.test(name) || check.visits.has(name)) continue
    if ((await insideFile(root, `${name}/visitas.json`)) !== null)
      differs(check, `a comparação deixou de fora a rodada gravada ${name}`)
  }
}

/** The run was stopped, or recorded before the command marked its end. */
export const INCOMPLETE = 'a comparação não foi até o fim: repita com outro --id'

/** The progress file must say the run finished, with these pairs and this behaviour. */
async function readProgress(check: Check, comparison: ComparacaoDeTela): Promise<Arms | null> {
  const relative = `${SCREEN_FOLDER}/${check.id}/andamento.json`
  const file = await insideFile(check.context.folder, relative)
  const value = file && (await readJson(file, relative, check.context.problems))
  if (!isRecord(value)) {
    differs(check, `não há ${relative}`)
    return null
  }
  if (value.completo !== true) differs(check, INCOMPLETE)
  if (!same(value.pares, comparison.pares))
    differs(check, 'os pares não são os gravados durante a medição')
  if (!same(value.comportamento ?? null, comparison.comportamento))
    differs(check, 'o comportamento não é o gravado durante a medição')
  // type rationale: each round of the arms is verified against its visits right after.
  return value.estabilidade as Arms
}

async function checkRounds(check: Check, comparison: ComparacaoDeTela, arms: Arms) {
  for (const [index, pair] of comparison.pares.entries())
    for (const side of ['original', 'alterada'] as const) {
      if (pair[side].versao !== comparison[side])
        differs(check, `o par ${index + 1} não mede a versão ${comparison[side]}`)
      await checkRound(check, pair[side], `par-${index + 1}-${side}`)
    }
  for (const arm of ['a', 'b'] as const)
    for (const [index, round] of arms[arm].entries()) {
      if (round.versao !== comparison.original)
        differs(check, 'a estabilidade precisa ser da versão original')
      await checkRound(check, round, `estab-${index + 1}${arm}`)
    }
  await checkComplete(check)
}

/** Everything the comparison states is recomputed with the rules of the comparison command. */
function checkResults(check: Check, comparison: ComparacaoDeTela, arms: Arms): void {
  const deciding = { medida: comparison.medida_principal, visita: comparison.visita_principal }
  const { pares } = comparison
  const sides = {
    arms,
    original: pares.map((pair) => pair.original),
    alterada: pares.map((pair) => pair.alterada),
  }
  const medidas = {
    primeira: measureLines(sides, 'primeira'),
    retorno: measureLines(sides, 'retorno'),
  }
  const estabilidade = stabilityOf(arms, deciding)
  const expected: [string, unknown, unknown][] = [
    ['estabilidade', comparison.estabilidade, estabilidade],
    ['resumo', comparison.resumo, summarizeScreenPairs(pares, deciding)],
    ['medidas', comparison.medidas, medidas],
    ['veredito', comparison.veredito, judgeScreen({ ...comparison, ...deciding })],
  ]
  for (const [name, found, recomputed] of expected)
    if (!same(found, recomputed))
      differs(check, `"${name}" não é o que as visitas gravadas sustentam`)
}

function checkMission(check: Check, comparison: ComparacaoDeTela): void {
  const { versions } = check.context
  for (const name of [comparison.original, comparison.alterada])
    if (!versions.has(name))
      differs(
        check,
        `a versão "${name}" não é do frontend desta missão: comparação de outra missão`,
      )
  if (!medidasDeTela.includes(comparison.medida_principal))
    differs(check, '"medida_principal" desconhecida')
}

/** True when a comparison of this screen was recorded, sound or not. */
export async function hasScreenComparison(folder: string, id: string): Promise<boolean> {
  return (await insideFile(folder, `${SCREEN_FOLDER}/${id}.json`)) !== null
}

/** Partial split of the typical visit: the one with the median time until the data. */
function splitOf(check: Check, side: Side, kind: TipoDeVisita): DivisaoDoTempo | null {
  const splits = visitsOf(check, side)
    .filter((visit) => visit.tipo === kind)
    .map((visit) => visit.divisao)
  return splits[medianSplit(splits)] ?? null
}

const visitsOf = (check: Check, side: Side): VisitaMedida[] =>
  [...check.visits]
    .filter(([name]) => name.startsWith('par-') && name.endsWith(`-${side}`))
    .flatMap(([, visits]) => visits)

const callsOf = (check: Check): Calls => ({
  original: callCounts(visitsOf(check, 'original')),
  alterada: callCounts(visitsOf(check, 'alterada')),
})

const splits = (check: Check) =>
  // type rationale: both sides and both kinds of visit are listed right here.
  Object.fromEntries(
    (['original', 'alterada'] as const).map((side) => [
      side,
      Object.fromEntries(kinds.map((kind) => [kind, splitOf(check, side, kind)])),
    ]),
  ) as ScreenEvidence['split']

/** A quick run to discard ideas, made with `comparar-tela --ensaio`. */
export const REHEARSAL =
  'é um ensaio rápido (--ensaio): serve para descartar ideias e não vira chamado; rode a comparação completa, sem --ensaio, com outro --id'

/** True for the result of a rehearsal, which proves nothing. */
const isRehearsal = (value: unknown): boolean =>
  isRecord(value) && (value.ensaio === true || String(value.formato).includes('ensaio'))

const hasShape = (value: unknown, id: string): value is ComparacaoDeTela =>
  isRecord(value) &&
  value.formato === 'performance-comparacao-tela-v1' &&
  value.id === id &&
  Array.isArray(value.pares) &&
  [value.resumo, value.medidas, value.veredito, value.mudanca, value.ambiente].every(isRecord)

async function diffOf(check: Check, comparison: ComparacaoDeTela): Promise<string> {
  const { mudanca } = comparison
  if (mudanca.arquivo !== `${SCREEN_FOLDER}/${check.id}.diff`)
    differs(check, `"mudanca.arquivo" deveria ser ${SCREEN_FOLDER}/${check.id}.diff`)
  const integrity: IntegrityContext = {
    folder: check.context.folder,
    erroMaximoPercentual: 0,
    problems: check.context.problems,
  }
  return (await loadChange(integrity, { id: check.id, mudanca }, check.where)) ?? ''
}

/** Recorded before the behaviour check could tell whether its own reading is trustworthy. */
export const OUTDATED =
  'gravada sem a conferência de leitura do comportamento: repita a comparação com outro --id'

function outdated({ comportamento }: ComparacaoDeTela): boolean {
  const behaviour: unknown = comportamento
  return isRecord(behaviour) && typeof behaviour.leitura_confiavel !== 'boolean'
}

async function verify(check: Check, comparison: ComparacaoDeTela): Promise<ScreenEvidence> {
  checkMission(check, comparison)
  const arms = await readProgress(check, comparison)
  const diff = await diffOf(check, comparison)
  if (arms) {
    await checkRounds(check, comparison, arms)
    checkResults(check, comparison, arms)
  }
  const { rotas_para_nova_carga: rotas } = newLoadOf(
    visitsOf(check, 'original'),
    visitsOf(check, 'alterada'),
  )
  return { comparison, diff, split: splits(check), calls: callsOf(check), rotas }
}

async function missing(folder: string, id: string): Promise<string> {
  const rehearsal = await insideFile(folder, `ensaios-de-tela/${id}.json`)
  return rehearsal === null ? 'a comparação não existe' : REHEARSAL
}

/** Read one screen comparison; null, with the problems, when it cannot be trusted. */
export async function loadScreenEvidence(
  context: ScreenContext,
  id: string,
): Promise<ScreenEvidence | null> {
  const where = `${SCREEN_FOLDER}/${id}.json`
  const problems = new Problems()
  const check: Check = {
    context: { ...context, problems },
    where,
    id,
    root: SCREEN_FOLDER,
    visits: new Map(),
  }
  let evidence: ScreenEvidence | null = null
  const file = await insideFile(context.folder, where)
  if (file === null) problems.add(where, await missing(context.folder, id))
  else {
    const value = await readJson(file, where, problems)
    try {
      if (isRehearsal(value)) problems.add(where, REHEARSAL)
      else if (!hasShape(value, id)) problems.add(where, 'não é uma comparação de tela com este id')
      else if (outdated(value)) problems.add(where, OUTDATED)
      else evidence = await verify(check, value)
    } catch {
      problems.add(where, 'faltam campos para conferir a comparação')
    }
  }
  context.problems.list.push(...problems.list)
  return problems.list.length ? null : evidence
}
