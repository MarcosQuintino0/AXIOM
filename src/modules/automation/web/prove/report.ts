import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { RESULTS } from '../files.js'
import type { CaseProof, Reason } from './verdict.js'

const SHOWN = 12

export interface Proof {
  /** `parcial`: nothing wrong in a run that skipped cases, rounds or phases. */
  veredito: 'pronto' | 'pronto-com-defeitos' | 'parcial' | 'reprovado'
  /** True only for a complete run: nothing else counts as delivery. */
  entrega: boolean
  hash: string
  motivos: Reason[]
  casos: CaseProof[]
  /** Cases measured now. The others kept the evidence of an earlier proof. */
  medidos: string[]
  semSabotagem: string[]
  defeitos: string[]
  /** Sabotages that the author accepted, with the reason. */
  aceites: string[]
  alertas: string[]
  tempoDaSuiteMs: number
  tempoTotalMs: number
}

function line({ attacks, omitted }: CaseProof) {
  const by = (verdict: string) => attacks.filter(({ outcome }) => outcome.verdict === verdict)
  const survivors = by('sobreviveu').map(({ sabotage }) => sabotage.name)
  return [
    `${by('acusada').length}/${attacks.length} acusadas`,
    ...(survivors.length ? ['sobreviveu: ' + survivors.join(', ')] : []),
    ...(by('sem-efeito').length ? [`${by('sem-efeito').length} sem efeito`] : []),
    ...(by('inconclusiva').length ? [`${by('inconclusiva').length} inconclusivas`] : []),
    ...(omitted.length ? [`fora do limite: ${omitted.join(', ')}`] : []),
  ].join('; ')
}

function limited<T>(items: T[]) {
  return items.length > SHOWN
    ? [...items.slice(0, SHOWN), `+${items.length - SHOWN} em ${RESULTS}/prova.json`]
    : items
}

/** Write the full proof into the suite and return the short summary. */
export function report(suite: string, proof: Proof) {
  const folder = join(suite, RESULTS)
  mkdirSync(folder, { recursive: true })
  const complete = {
    ...proof,
    casos: proof.casos.map(({ id, attacks, omitted }) => ({
      id,
      omitidas: omitted,
      sabotagens: attacks.map(({ sabotage, outcome }) => ({
        nome: sabotage.name,
        chamada: sabotage.endpoint,
        resultado: outcome.verdict,
        ...(outcome.detail && { detalhe: outcome.detail }),
      })),
    })),
  }
  // A partial run must not replace the record of the last complete one.
  const file = proof.entrega ? 'prova.json' : 'prova-parcial.json'
  writeFileSync(join(folder, file), JSON.stringify(complete, null, 2) + '\n')
  const matrix = proof.casos.map((item) => `${item.id}: ${line(item)}`)
  return {
    veredito: proof.veredito,
    entrega: proof.entrega,
    motivos: limited(proof.motivos),
    provadosAgora: proof.medidos.length,
    provaMantida: proof.casos.filter(({ id }) => !proof.medidos.includes(id)).length,
    matriz: limited(matrix),
    ...(proof.semSabotagem.length && { semSabotagemPossivel: limited(proof.semSabotagem) }),
    ...(proof.defeitos.length && { defeitos: proof.defeitos }),
    ...(proof.aceites.length && { aceites: proof.aceites }),
    ...(proof.alertas.length && { alertas: limited(proof.alertas) }),
    tempoDaSuiteMs: proof.tempoDaSuiteMs,
    tempoTotalMs: proof.tempoTotalMs,
    detalhe: RESULTS + '/' + file,
  }
}
