import type { CaseSpec, CaseTools, Commit, Sale, Scenario } from './model.js'

/** A scenario of the catalog. With `hazard` it exists only when a commit brings that behaviour. */
export interface CaseDefinition extends Scenario {
  hazard?: Commit['hazard']
}

/** Build the specification of a scenario. */
export const spec = (
  id: string,
  title: string,
  rule: string,
  origin: string,
  priority: CaseSpec['priority'] = 'high',
): CaseSpec => ({ id, title, rule, origin, priority })

interface NewSale {
  cents?: number
  installments?: number
  date?: string
}

/** Read a sale that must exist. */
export function readSale(tools: CaseTools, id: string): Sale {
  const sale = tools.lab.sale(id)
  if (!sale) throw new Error(`Sale not found: ${id}`)
  return sale
}

/** Create a synthetic paid sale for one scenario and read it back. */
export async function paidSale(tools: CaseTools, input: NewSale = {}): Promise<Sale> {
  const { cents = 15_000, installments = 1, date = '2026-12-20' } = input
  const [receipt] = await tools.act('criar', [{ kind: 'create-sale', cents, installments, date }])
  return readSale(tools, receipt?.sale ?? '')
}

/** Cancel a sale once. */
export async function cancelOnce(tools: CaseTools, sale: Sale): Promise<void> {
  await tools.act('cancelar', [{ kind: 'cancel-sale', sale: sale.id }])
}

/** Save a note in a sale. */
export async function saveNote(tools: CaseTools, sale: Sale, note: string): Promise<void> {
  await tools.act('anotar', [{ kind: 'edit-note', sale: sale.id, note }])
}

/** History of a sale as lines of the evidence timeline. */
export const timelineOf = (tools: CaseTools, sale: Sale) =>
  tools.lab.history(sale.id).map((line) => ({ ...line, source: 'Histórico' }))

/** Compare two texts read from the laboratory, with the history of the sale. */
export function compare(tools: CaseTools, sale: Sale, expected: string, observed: string) {
  return {
    subject: `Venda ${sale.id}`,
    expected,
    observed,
    matches: expected === observed,
    timeline: timelineOf(tools, sale),
  }
}
