import type { MeasureScript, Step } from '../script.js'
import type { Estado } from '../script-extras.js'
import type { Janela } from './types.js'

/** Desktop and narrow windows in which every situation is compared. */
export const WINDOWS: Record<Janela, { width: number; height: number }> = {
  computador: { width: 1366, height: 768 },
  estreita: { width: 390, height: 844 },
}

export interface Situation {
  nome: string
  passos: Step[]
  estado?: Estado
}

/** Opening, every item of `conferir` and every item of `estados`, each from a fresh page. */
export function situationsOf(script: MeasureScript): Situation[] {
  return [
    { nome: 'abertura', passos: [] },
    ...script.conferir.map((item) => ({
      nome: 'conferir: ' + item.nome,
      // type rationale: parseScreenScript validated every item as a step.
      passos: item.passos as Step[],
    })),
    ...script.estados.map((estado) => ({ nome: 'estado: ' + estado.nome, passos: [], estado })),
  ]
}
