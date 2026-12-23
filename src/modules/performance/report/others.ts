import { readdir } from 'node:fs/promises'
import path from 'node:path'

import type { Comparacao } from '../../../contracts/performance.js'
import { ms, percent } from './format.js'
import { statusNames } from './words.js'

/** A comparison that was measured but that no finding cites. */
export interface OtherComparison {
  id: string
  /** Null when the file no longer matches its rounds, so none of its numbers is shown. */
  comparacao: Comparacao | null
}

/** IDs in `comparacoes/` that no finding cites. */
export async function uncitedComparisons(
  folder: string,
  cited: ReadonlySet<string>,
): Promise<string[]> {
  const names = await readdir(path.join(folder, 'comparacoes')).catch(() => [])
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .filter((id) => !cited.has(id))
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
function row({ id, comparacao }: OtherComparison): OtherRow {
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
      ? `${measure} ${ms(resumo.original_ms)} para ${ms(resumo.alterada_ms)} (${speed})`
      : 'nenhum par medido',
    motivos: veredito.motivos.join('; '),
  }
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
