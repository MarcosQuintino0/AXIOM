/*
 * Whether the opinion went everywhere the delivery reaches. AXIOM knows the changed files and the
 * ones that use them. The investigator says what proves each one, or what the code shows about it.
 */
import { isDeepStrictEqual } from 'node:util'

import { type Change, isCode } from './changes.js'
import type { Dependent } from './dependents.js'
import type { Affected } from './opinion.js'
import { matched, type Results, type TestResult, twin } from './review.js'

/** Where the delivery reaches, as AXIOM found it in the code. */
export interface Extent {
  changes: readonly Change[]
  dependents: readonly Dependent[]
}

/** `codigo/web/src/a.ts:12` and `src/a.ts` are the same file. */
const bare = (path: string) =>
  path
    .replaceAll('\\', '/')
    .replace(/^(?:\.?\/)?(?:codigo|anterior|entregue)\//, '')
    .replace(/:\d+(?:-\d+)?$/, '')

/** Whether one path of the opinion is this file, or a folder around it. */
function covers(path: string, file: string) {
  const name = bare(path)
  if (!name || name === '/') return false
  if (name.endsWith('/')) return `/${file}`.includes(`/${name.replace(/^\//, '')}`)
  return `/${name}`.endsWith(`/${file}`) || `/${file}`.endsWith(`/${name}`)
}
const placesOf = (file: string, affected: readonly Affected[]) =>
  affected.filter(({ files }) => files.some((path) => covers(path, file)))

/** Whether the two versions answered something different to this test. */
const answersApart = (result: TestResult) =>
  result.differences.length > 0 ||
  result.after.checks.some((check) => {
    const old = twin(result, check)
    return !old || old.passed !== check.passed || !isDeepStrictEqual(old.got, check.got)
  })

const changedCode = ({ changes }: Extent) =>
  changes.filter(({ file, test, generated }) => !test && !generated && isCode(file))

const described = ({ file, functions }: Change) =>
  functions.length ? `${file} (${functions.slice(0, 8).join(', ')})` : file

/** Changed code that the opinion does not mention. */
export const unseenChanges = (extent: Extent, affected: readonly Affected[]) =>
  changedCode(extent)
    .filter(({ file }) => !placesOf(file, affected).length)
    .map(described)

/** Changed code whose proofs answer the same in both versions, and nobody says why. */
function silentChanges(extent: Extent, affected: readonly Affected[], results: Results) {
  return changedCode(extent)
    .filter(({ file }) => {
      const places = placesOf(file, affected)
      const tests = places.flatMap(({ proofs }) => proofs).map(({ test }) => results.get(test))
      const compared = tests.filter((it) => it?.before)
      if (!compared.length || places.some(({ note }) => note)) return false
      return !compared.some((it) => it && answersApart(it))
    })
    .map(described)
}

const listed = (title: string, lines: readonly string[]) =>
  lines.length ? [`${title}\n${lines.map((line) => `  ${line}`).join('\n')}`] : []

/** A place needs a test that ran, or what the code says about it. */
const emptyPlaces = (affected: readonly Affected[], results: Results) =>
  affected.flatMap(({ where, proofs, note }) => {
    const ran = proofs.some((proof) => matched(proof, results).length)
    if (ran || (!proofs.length && note)) return []
    return proofs.length
      ? [`Em "alcance", nenhuma prova de "${where}" rodou com uma verificação`]
      : [
          `Em "alcance", "${where}" está sem prova. Teste, ou diga em "nota" o que o código dele mostra. Se a tela não roda aqui, leia o que ela guarda e envia e repita os mesmos pedidos no servidor`,
        ]
  })

/** What an opinion about a delivery still has to say about the places that it reaches. */
export function affectedProblems(
  extent: Extent,
  affected: readonly Affected[],
  results: Results,
): string[] {
  const unseen = extent.dependents.filter(({ file }) => !placesOf(file, affected).length)
  return [
    ...listed('Isto mudou e não está nos "arquivos" de nenhum item de "alcance":', [
      ...unseenChanges(extent, affected),
    ]),
    ...listed(
      'Isto usa o que mudou e não está em "alcance". Abra cada um: se ele grava, lê ou recalcula o dado, teste. Se só tem um nome igual, junte todos em um item com a nota:',
      unseen.map(({ file, names }) => `${file}: ${names.slice(0, 6).join(', ')}`),
    ),
    ...listed(
      'Isto mudou, e as provas dele responderam igual nas duas versões. Ache o estado ou a entrada em que a mudança age, ou diga em "nota" por que o efeito não dá para ver:',
      silentChanges(extent, affected, results),
    ),
    ...emptyPlaces(affected, results),
  ]
}
