/*
 * Whether the opinion went everywhere the delivery reaches. AXIOM knows the changed files and the
 * ones that use them. The investigator says what proves each one, or what the code shows about it.
 */
import { isDeepStrictEqual } from 'node:util'

import { type Change, placeOf } from './changes.js'
import type { Dependents } from './dependents.js'
import { hasData, isProduct } from './file-kinds.js'
import type { Affected, Opinion } from './opinion.js'
import { type Results, type TestResult, twin, unfit } from './review.js'

/** Where the delivery reaches, as AXIOM found it in the code. */
export interface Extent extends Dependents {
  changes: readonly Change[]
}
type Work = Pick<Opinion, 'affected' | 'discarded'>

/**
 * The path as it was written, and then without each folder of the room that may come before it.
 * `codigo/web/src/a.ts:12` is `web/src/a.ts`. The product may also have a folder with that name.
 */
function readings(path: string) {
  const whole = path
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/:\d+(?:-\d+)?$/, '')
  const room = [...whole.matchAll(/(?<=^|\/)(?:codigo|anterior|entregue)\//g)]
  const shorter = room.map((it) => whole.slice(it.index + it[0].length))
  return [whole, ...shorter].filter((it) => it && it !== '/')
}
const insideOf = (place: string) => place.slice(place.indexOf('/') + 1)

/** The files that one path of the opinion means. A path that fits two places means none of them. */
function meant(path: string, places: readonly string[]): readonly string[] {
  for (const name of readings(path)) {
    const folder = name.endsWith('/')
    const fits = (text: string) => (folder ? text.startsWith(name) : text === name)
    const inside = (text: string) =>
      folder ? text.includes(`/${name}`) : text.endsWith(`/${name}`)
    const ways = [fits, (place: string) => fits(insideOf(place)), inside]
    const found = ways.map((way) => places.filter(way)).find(({ length }) => length)
    if (!found) continue
    // A folder is one place, although it has many files.
    const apart = new Set(found.map((it) => (folder ? it.slice(0, it.indexOf(name)) : it)))
    return apart.size === 1 ? found : []
  }
  return []
}

const changedFiles = ({ changes }: Extent) => changes.filter(({ file }) => isProduct(file))

/** In each file that the delivery reaches, the items of the opinion that speak of it. */
function itemsByPlace(extent: Extent, affected: readonly Affected[]) {
  const places = [
    ...new Set([
      ...changedFiles(extent).map(placeOf),
      ...extent.dependents.map(({ file }) => file),
    ]),
  ]
  const items = new Map(places.map((place) => [place, new Set<Affected>()]))
  for (const item of affected)
    for (const path of item.files)
      for (const place of meant(path, places)) items.get(place)?.add(item)
  return items
}

/** Whether the two versions answered something different to this test. */
const answersApart = (result: TestResult) =>
  result.differences.length > 0 ||
  result.after.checks.some((check) => {
    const old = twin(result, check)
    return !old || old.passed !== check.passed || !isDeepStrictEqual(old.got, check.got)
  })

const described = (change: Change) => {
  const { functions } = change
  return placeOf(change) + (functions.length ? ` (${functions.slice(0, 8).join(', ')})` : '')
}

/** Changed files that the opinion does not mention. */
export function unseenChanges(extent: Extent, affected: readonly Affected[]) {
  const items = itemsByPlace(extent, affected)
  return changedFiles(extent)
    .filter((change) => !items.get(placeOf(change))?.size)
    .map(described)
}

/** The tests of one item that ran until the end and that the investigator did not throw away. */
export const goodProofs = ({ proofs }: Affected, results: Results, { discarded }: Work) =>
  proofs.filter((proof) => !unfit(proof, { results, opinion: { discarded } }))

/** Changed code whose proofs answer the same in both versions, and nobody says why. */
function silentChanges(extent: Extent, work: Work, results: Results) {
  const items = itemsByPlace(extent, work.affected)
  return changedFiles(extent)
    .filter((change) => {
      const own = [...(items.get(placeOf(change)) ?? [])]
      if (!hasData(change.file) || own.some(({ note }) => note)) return false
      const tests = own.flatMap((item) => goodProofs(item, results, work))
      const compared = tests
        .flatMap(({ test }) => results.get(test) ?? [])
        .filter((it) => it.before)
      return compared.length > 0 && !compared.some(answersApart)
    })
    .map(described)
}

/** With more than this, it is time to speak of folders. */
const mostListed = 60
function listed(title: string, lines: readonly string[]) {
  if (!lines.length) return []
  const left = lines.length - mostListed
  const more = left > 0 ? [`e mais ${left}. Cite as pastas inteiras, com \`/\` no fim`] : []
  const shown = [...lines.slice(0, mostListed), ...more].map((line) => `  ${line}`)
  return [`${title}\n${shown.join('\n')}`]
}

/** A place needs a test that ran, or what the code says about it. */
const emptyPlaces = (work: Work, results: Results) =>
  work.affected.flatMap((item) => {
    const { where, proofs, note } = item
    if (goodProofs(item, results, work).length || (!proofs.length && note)) return []
    if (!proofs.length)
      return [
        `Em "alcance", "${where}" está sem prova. Teste, ou diga em "nota" o que o código dele mostra. Se a tela não roda aqui, leia o que ela guarda e envia e repita os mesmos pedidos no servidor`,
      ]
    const opinion = { discarded: work.discarded }
    return [
      `Em "alcance", "${where}": ${proofs.map((proof) => unfit(proof, { results, opinion })).join('; ')}`,
    ]
  })

/** Places without the choice of the investigator. AXIOM does not judge the choice, it only shows it. */
function depthProblems({ affected }: Work) {
  const open = affected.filter(({ depth }) => !depth).map(({ where }) => `"${where}"`)
  if (!open.length) return []
  return [
    `Diga em "profundidade" se cada lugar foi testado \`raso\` ou \`fundo\`, e o motivo em "porque": ${open.join(', ')}`,
  ]
}

/** What an opinion about a delivery still has to say about the places that it reaches. */
export function affectedProblems(extent: Extent, work: Work, results: Results): string[] {
  const items = itemsByPlace(extent, work.affected)
  const unseen = extent.dependents.filter(({ file }) => !items.get(file)?.size)
  return [
    ...listed(
      'Isto mudou e não está nos "arquivos" de nenhum item de "alcance". Escreva o caminho como aparece aqui, ou a pasta com `/` no fim:',
      unseenChanges(extent, work.affected),
    ),
    ...listed(
      'Isto usa o que mudou e não está em "alcance". Abra cada um: se ele grava, lê ou recalcula o dado, teste. Se só tem um nome igual, junte todos em um item com a nota:',
      unseen.map(({ file, names }) => `${file}: ${names.slice(0, 6).join(', ')}`),
    ),
    ...listed(
      'Isto mudou, e as provas dele responderam igual nas duas versões. Ache o estado ou a entrada em que a mudança age, ou diga em "nota" por que o efeito não dá para ver:',
      silentChanges(extent, work, results),
    ),
    ...emptyPlaces(work, results),
    ...depthProblems(work),
  ]
}
