import type { ComportamentoDeTela, DiferencaDeTela } from '../../../../contracts/screen-compare.js'
import type { ChamadaEsperada } from '../script-extras.js'
import { compareCalls } from './calls.js'
import { describeDifference, plain } from './describe.js'
import { missing } from './lines.js'
import { comparePictures } from './pixels.js'
import type { ScreenReading, SituationReading } from './types.js'
import { learnVolatile, stabilize } from './unstable.js'

/** Above this share of self-changing lines the screen cannot support proof. */
const UNSTABLE_LIMIT = 0.15
const MIN_UNSTABLE_LINES = 6
const MAX_DIFFERENCES = 30
const MAX_UNSTABLE_LISTED = 20
/** Fewer differing pixels than this are not worth a picture. */
const MIN_PIXELS_PERCENT = 0.05

interface Trio {
  first: SituationReading
  second: SituationReading
  changed: SituationReading
}

interface Found {
  refused: DiferencaDeTela[]
  /** Why the readings themselves cannot be trusted. */
  problems: Set<string>
  declared: DiferencaDeTela[]
  unstable: Set<string>
  callsChanged: boolean
  matched: Set<ChamadaEsperada>
}

type Text = Pick<DiferencaDeTela, 'original' | 'alterada'>

const placeOf = (trio: Trio) => `${trio.changed.janela}, ${trio.changed.situacao}`

const entry = (trio: Trio, tipo: DiferencaDeTela['tipo'], text: Text): DiferencaDeTela => ({
  situacao: trio.changed.situacao,
  janela: trio.changed.janela,
  tipo,
  ...text,
})

/** Compare one section of lines, leaving out what changes by itself. */
function section(trio: Trio, key: 'estrutura' | 'texto', found: Found): Text | undefined {
  const volatile = learnVolatile(trio.first[key], trio.second[key])
  const where = placeOf(trio)
  for (const slot of volatile.slots)
    found.unstable.add(`${where}: ${plain(`${slot.prefix}…${slot.suffix}`)}`)
  for (const line of volatile.optional.keys()) found.unstable.add(`${where}: ${plain(line)}`)
  const share = volatile.count / Math.max(trio.first[key].length, 1)
  if (share > UNSTABLE_LIMIT && volatile.count >= MIN_UNSTABLE_LINES)
    found.problems.add(
      `${where}: ${Math.round(share * 100)}% das linhas mudam sozinhas entre duas leituras da original; esconda essas áreas no roteiro`,
    )
  return describeDifference(
    stabilize(trio.first[key], volatile),
    stabilize(trio.changed[key], volatile),
  )
}

function content(trio: Trio, found: Found): void {
  const structure = section(trio, 'estrutura', found)
  const text = section(trio, 'texto', found)
  // The visible text says it in the words of the user; the tree only when the text is the same.
  const difference = text ?? structure
  if (difference) found.refused.push(entry(trio, 'texto-ou-controle', difference))
}

/** Steps that failed, focus and downloads. */
function actions(trio: Trio, found: Found): void {
  const { first, second, changed } = trio
  const broken = first.falhas.filter((item) => second.falhas.includes(item))
  if (broken.length)
    found.problems.add(
      `${placeOf(trio)}: não funcionou nem na original (${broken.join('; ')}); confira o roteiro`,
    )
  const flaky = [...missing(first.falhas, second.falhas), ...missing(second.falhas, first.falhas)]
  if (flaky.length)
    found.problems.add(
      `${placeOf(trio)}: a original não se comportou igual nas duas leituras (${flaky.join('; ')})`,
    )
  const failed = missing(changed.falhas, [...first.falhas, ...second.falhas])
  if (failed.length)
    found.refused.push(
      entry(trio, 'texto-ou-controle', { original: 'funcionava', alterada: failed.join('; ') }),
    )
  const focusKept = changed.foco === first.foco || first.foco !== second.foco
  if (!focusKept && changed.situacao.startsWith('conferir'))
    found.refused.push(
      entry(trio, 'texto-ou-controle', {
        original: `o foco do teclado ficava em ${first.foco}`,
        alterada: `o foco foi para ${changed.foco}`,
      }),
    )
  if (first.downloads.join() === second.downloads.join()) {
    const difference = describeDifference(first.downloads, changed.downloads)
    if (difference)
      found.refused.push(
        entry(trio, 'texto-ou-controle', {
          original: `download: ${difference.original}`,
          alterada: `download: ${difference.alterada}`,
        }),
      )
  }
}

function errors(trio: Trio, found: Found): void {
  const known = (reading: SituationReading) => [...reading.console, ...reading.falhas_de_rede]
  const before = new Set([...known(trio.first), ...known(trio.second)])
  const added = known(trio.changed).filter((item) => !before.has(item))
  if (added.length)
    found.refused.push(
      entry(trio, 'console', {
        original: 'sem este erro',
        alterada: added.slice(0, 3).join(' | '),
      }),
    )
}

function calls(trio: Trio, declared: readonly ChamadaEsperada[], found: Found): void {
  const result = compareCalls(trio.first, trio.second, trio.changed, declared)
  found.callsChanged ||= result.changed
  for (const item of result.matched) found.matched.add(item)
  for (const path of result.unstable)
    found.unstable.add(`${trio.changed.janela}, ${trio.changed.situacao}: chamada ${path}`)
  if (result.refused) found.refused.push(entry(trio, 'chamadas', result.refused))
  if (result.declared) found.declared.push(entry(trio, 'chamadas', result.declared))
}

/** Stable and unique name of the pictures of a situation. */
export function pictureName(index: number, reading: SituationReading): string {
  const slug = reading.situacao
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
  return `comportamento/${index + 1}-${reading.janela}-${slug}`
}

/** The three readings of each situation of the changed version. */
export function trios(first: ScreenReading, second: ScreenReading, changed: ScreenReading): Trio[] {
  const find = (reading: ScreenReading, wanted: SituationReading) => {
    const found = reading.situacoes.find(
      (item) => item.situacao === wanted.situacao && item.janela === wanted.janela,
    )
    if (!found) throw new Error(`Leituras de roteiros diferentes: falta "${wanted.situacao}"`)
    return found
  }
  if (first.situacoes.length !== changed.situacoes.length)
    throw new Error('Leituras de roteiros diferentes: quantidade de situações')
  return changed.situacoes.map((item) => ({
    first: find(first, item),
    second: find(second, item),
    changed: item,
  }))
}

function pictures(all: Trio[]): ComportamentoDeTela['imagens'] {
  return all.flatMap((trio, index) => {
    const { percentage } = comparePictures(trio.first.print, trio.second.print, trio.changed.print)
    if (percentage < MIN_PIXELS_PERCENT) return []
    return [
      {
        situacao: trio.changed.situacao,
        janela: trio.changed.janela,
        pixels_percentual: percentage,
        arquivo: pictureName(index, trio.changed) + '-diferenca.png',
      },
    ]
  })
}

/** Readings that had to be repeated come first in the list, so they are never cut off. */
const notes = (all: Trio[]) =>
  all.flatMap((trio) =>
    [trio.first, trio.second, trio.changed].flatMap((reading) =>
      (reading.avisos ?? []).map((note) => `${placeOf(trio)}: ${note}`),
    ),
  )

/** The larger of the two readings of the original, so that noise never looks like an increase. */
const callCounts = (all: Trio[]): ComportamentoDeTela['chamadas_por_situacao'] =>
  all.map(({ first, second, changed }) => ({
    situacao: changed.situacao,
    janela: changed.janela,
    original: {
      total: Math.max(first.chamadas.length, second.chamadas.length),
      simultaneas: Math.max(first.simultaneas, second.simultaneas),
    },
    alterada: { total: changed.chamadas.length, simultaneas: changed.simultaneas },
  }))

/** Seen by the tool in every reading of both versions, never taken from the script. */
const withoutDataCalls = (all: Trio[]) =>
  all.length > 0 &&
  all.every(({ first, second, changed }) =>
    [first, second, changed].every((reading) => reading.chamadas_de_dados === 0),
  )

/** `conferir` is always needed; `estados` only when there is a data call to answer for. */
function completeness(all: Trio[], names: readonly string[]) {
  const has = (kind: string) => names.some((name) => name.startsWith(kind))
  const noData = withoutDataCalls(all)
  return {
    roteiro_completo: has('conferir:') && (has('estado:') || noData),
    ...(noData ? { sem_chamadas_de_dados: true } : {}),
  }
}

/** A declaration that never happened means the change is not the one described. */
function unused(declared: readonly ChamadaEsperada[], found: Found, sample: Trio): void {
  for (const item of declared.filter((rule) => !found.matched.has(rule)))
    found.refused.push(
      entry(sample, 'chamadas', {
        original: `declarado: ${item.chamada} de ${item.de} para ${item.para}`,
        alterada: 'não aconteceu assim em nenhuma situação',
      }),
    )
}

function capped(list: DiferencaDeTela[]): DiferencaDeTela[] {
  if (list.length <= MAX_DIFFERENCES) return list
  const last = list[MAX_DIFFERENCES - 1]!
  return [
    ...list.slice(0, MAX_DIFFERENCES - 1),
    { ...last, alterada: `e mais ${list.length - MAX_DIFFERENCES + 1} diferença(s) parecidas` },
  ]
}

/**
 * Compare a changed version with two readings of the original. Pure: the difference between the
 * two originals says what changes by itself and is left out.
 */
export function compareReadings(
  first: ScreenReading,
  second: ScreenReading,
  changed: ScreenReading,
  declared: readonly ChamadaEsperada[] = [],
): ComportamentoDeTela {
  const all = trios(first, second, changed)
  const found: Found = {
    refused: [],
    problems: new Set(),
    declared: [],
    unstable: new Set(),
    callsChanged: false,
    matched: new Set(),
  }
  for (const trio of all) {
    actions(trio, found)
    content(trio, found)
    errors(trio, found)
    calls(trio, declared, found)
  }
  if (all[0]) unused(declared, found, all[0])
  const names = [...new Set(all.map((trio) => trio.changed.situacao))]
  return {
    situacoes: names,
    ...completeness(all, names),
    leitura_confiavel: found.problems.size === 0,
    problemas: [...found.problems].slice(0, MAX_UNSTABLE_LISTED),
    reprovam: capped(found.refused),
    declaradas: capped(found.declared),
    imagens: pictures(all),
    instaveis: [...notes(all), ...found.unstable].slice(0, MAX_UNSTABLE_LISTED),
    chamadas_mudaram: found.callsChanged,
    chamadas_por_situacao: callCounts(all),
  }
}
