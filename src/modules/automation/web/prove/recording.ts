import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../../contracts/record.js'
import { requireThat as check } from '../../../../core/shared/assertions.js'

export type Scalar = string | number | boolean
export type Field = Scalar | Scalar[]

/** One call that the screen made, as the suite mechanism recorded it. */
export interface Call {
  metodo: string
  caminho: string
  origem: string
  escrita: boolean
  status: number
  tipo: string
  enviado: { formato: string; campos: Record<string, Field>; secretos: string[] }
  cabecalhos: Record<string, string>
  corpo: string
}

export interface Recording {
  chamadas: Call[]
  digitados: { valor: string; opcoes: string[] }[]
  /** Hosts that the suite is allowed to test, besides local ones. */
  autorizados: string[]
  tela: string
  /** Server failures that the test itself simulated. */
  simuladas: { metodo: string; rota: string }[]
}

function isRecording(value: unknown): value is Recording {
  return (
    isRecord(value) &&
    typeof value.tela === 'string' &&
    Array.isArray(value.digitados) &&
    Array.isArray(value.autorizados) &&
    Array.isArray(value.simuladas) &&
    Array.isArray(value.chamadas) &&
    value.chamadas.every(
      (call) => isRecord(call) && isRecord(call.enviado) && isRecord(call.enviado.campos),
    )
  )
}

/** Read the files the mechanism wrote, one per case. */
export function readRecords<T>(folder: string, accepts: (value: unknown) => value is T) {
  const records = new Map<string, T>()
  if (!existsSync(folder)) return records
  for (const name of readdirSync(folder)) {
    const value: unknown = JSON.parse(readFileSync(join(folder, name), 'utf8'))
    check(accepts(value), 'Unexpected record written by the suite mechanism: ' + name)
    records.set(decodeURIComponent(name.replace(/\.json$/, '')), value)
  }
  return records
}

/** Calls recorded for each case in the recording round. */
export const readRecordings = (folder: string) => readRecords(folder, isRecording)
