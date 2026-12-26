/* What each recorded step typed and changed. Only values that the proof kept, never a guess. */
import { money } from '../missions/money.js'
import { hiddenText, publicText } from './capture/records.js'
import type { ProofStep, SaleState } from './model.js'
import { hidden, protect } from './protect.js'

const mostShown = 200

/** A text of the test between quotes, or the notice that it was hidden. */
function quoted(value: string): string {
  if (value === '') return 'vazio'
  const safe = protect(publicText(value))
  // The proof keeps a mask, which is told apart here from a text that the test really used.
  const masked = safe === hiddenText || safe.includes(hidden)
  if (masked) return 'oculto pela proteção de dados'
  return safe.length > mostShown ? `"${safe.slice(0, mostShown)}…" (cortado aqui)` : `"${safe}"`
}

/** The request tells what was typed. Without it, the note read afterwards is named as a reading. */
function typedIn({ kind, requests, exchanges, after }: ProofStep): string[] {
  if (kind !== 'edit-note') return []
  const sent = exchanges.find((call) => call.method === 'POST')?.request['observacao']
  if (sent !== undefined) return [`Texto enviado: ${quoted(sent)}`]
  const [sale, ...others] = after
  if (!sale || others.length > 0 || requests !== 1) return ['O texto enviado não foi gravado']
  return [`Texto lido na venda depois do passo: ${quoted(sale.note)}`]
}

const balanceOf = ({ movements }: SaleState) =>
  money(movements.reduce((total, { cents }) => total + cents, 0))

/** The balance around the step. The agents receive only the reading made after every step. */
function balancesIn({ kind, origin, before, after }: ProofStep): string[] {
  if (origin !== 'performed' || kind === 'create-sale') return []
  return before.flatMap((old) => {
    const now = after.find((sale) => sale.id === old.id)
    if (!now) return []
    const [from, to] = [balanceOf(old), balanceOf(now)]
    return from === to
      ? [`Saldo de ${old.id} antes e depois: ${from}`]
      : [`Saldo de ${old.id} antes: ${from}, depois: ${to}`]
  })
}

/** Protected sentences, without a final period, that tell one step from another. */
export const stepFacts = (step: ProofStep): string[] => [...typedIn(step), ...balancesIn(step)]
