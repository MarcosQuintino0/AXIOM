import { readdir } from 'node:fs/promises'
import path from 'node:path'

import type { AchadosFile, Comparacao } from '../../../contracts/performance.js'
import { ms, percent } from './format.js'
import { measureName } from './numbers.js'
import type { Problems } from './shape.js'
import { statusNames } from './words.js'

/** A comparison that was measured but that no finding cites. */
export interface OtherComparison {
  id: string
  /** Null when the file no longer matches its rounds, so none of its numbers is shown. */
  comparacao: Comparacao | null
  /** Why a corrected version took its place. Its result is still shown. */
  substituida?: string
}

/** IDs in `comparacoes/` that no finding cites. */
export async function uncitedComparisons(
  folder: string,
  cited: ReadonlySet<string>,
): Promise<string[]> {
  return (await savedIds(folder, 'comparacoes')).filter((id) => !cited.has(id))
}

/** IDs of the comparison files of one folder of the evidence, sorted. */
export async function savedIds(folder: string, kind: string): Promise<string[]> {
  const names = await readdir(path.join(folder, kind)).catch(() => [])
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort()
}

export interface OtherRow {
  id: string
  api: string
  situacao: string
  resultado: string
  motivos: string
}

/** The speed is told even when the change was refused for another reason. */
function measuredRow({ id, comparacao }: OtherComparison): OtherRow {
  if (!comparacao)
    return {
      id,
      api: '',
      situacao: 'Não conferida',
      resultado: '',
      motivos: 'os números não batem mais com as rodadas gravadas',
    }
  const { api, medida_principal: measure, pares, resumo, veredito } = comparacao
  const gain = resumo.ganho_percentual
  const speed = `${percent(Math.abs(gain))} ${gain < 0 ? 'mais lenta' : 'mais rápida'}`
  return {
    id,
    api,
    situacao: statusNames[veredito.situacao],
    resultado: pares.length
      ? `${measureName(measure)} ${ms(resumo.original_ms)} para ${ms(resumo.alterada_ms)} (${speed})`
      : 'nenhum par medido',
    motivos: veredito.motivos.join('; '),
  }
}

/** The verdict of a replaced comparison stays readable, but it no longer stands by itself. */
function row(other: OtherComparison): OtherRow {
  const found = measuredRow(other)
  if (other.substituida === undefined) return found
  return {
    ...found,
    situacao: `Substituída, não aplicar (resultado: ${found.situacao})`,
    motivos: [other.substituida, found.motivos].filter(Boolean).join('; '),
  }
}

/** Screen and whole screen comparisons of the mission, apart from those the findings cite. */
export async function uncitedScreenComparisons(
  folder: string,
  cited: ReadonlySet<string>,
): Promise<string[]> {
  const found = [
    ...(await savedIds(folder, 'comparacoes-de-tela')),
    ...(await savedIds(folder, 'comparacoes-conjuntas')),
  ]
  return found.filter((id) => !cited.has(id))
}

/** Why each replaced comparison was replaced, by ID. */
export const replacedReasons = (replaced: AchadosFile['substituidas']): Map<string, string> =>
  new Map((replaced ?? []).map((item) => [item.comparacao, item.motivo]))

/**
 * Mark the API comparisons that the findings file says were replaced, and refuse an ID that no
 * uncited comparison of the API, of the screen or of the whole screen has.
 */
export function markReplaced(
  others: readonly OtherComparison[],
  findings: Pick<AchadosFile, 'substituidas' | 'conjunto'>,
  elsewhere: readonly string[],
  problems: Problems,
): OtherComparison[] {
  const reasons = replacedReasons(findings.substituidas)
  const own = others.map((item) => item.id).filter((id) => id !== findings.conjunto)
  const known = new Set([...own, ...elsewhere])
  for (const id of reasons.keys())
    if (!known.has(id))
      problems.add(
        'substituidas',
        `"${id}" precisa existir em comparacoes/, comparacoes-de-tela/ ou comparacoes-conjuntas/ e não ser usada em um achado nem no conjunto`,
      )
  return others.map((item) => {
    const substituida = reasons.get(item.id)
    return substituida === undefined ? item : { ...item, substituida }
  })
}

/** One row for each comparison without a finding, ready to be shown. */
export const otherRows = (others: readonly OtherComparison[]): OtherRow[] => others.map(row)

const intro =
  'Foram medidas e não viraram achado. Ficam aqui para nenhum resultado sumir do relatório.'

/** The same list for the Markdown summary. `plain` escapes the text. */
export function othersSummary(
  others: readonly OtherComparison[],
  plain: (text: string) => string,
): string[] {
  if (!others.length) return []
  const lines = otherRows(others).map((item) => {
    const facts = [item.api, item.resultado, item.motivos].filter(Boolean).map(plain)
    return `- ${plain(item.id)} · ${item.situacao}: ${facts.join('; ')}.`
  })
  return ['', '## Outras comparações feitas', '', intro, '', ...lines]
}
