import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

import type { MedidaDeTela } from '../../../../contracts/screen-measure.js'
import { save } from '../../../../core/persistence/json.js'
import { maskText } from '../privacy.js'
import type { MeasuredVisit } from './round.js'

/** Every text inside a value, with secrets and personal data hidden. */
export function deepMask<T>(value: T, secrets: readonly string[]): T {
  // type rationale: masking a string gives a string, so the type of the value is kept.
  if (typeof value === 'string') return maskText(value, secrets) as T
  // type rationale: an array stays an array with each item masked.
  if (Array.isArray(value)) return value.map((item) => deepMask<unknown>(item, secrets)) as T
  if (typeof value !== 'object' || value === null) return value
  // type rationale: an object keeps its keys; only the texts inside are masked.
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, deepMask<unknown>(item, secrets)]),
  ) as T
}

export interface Recorded {
  folder: string
  record: MedidaDeTela
  causes: string
  visits: readonly MeasuredVisit[]
  secrets: readonly string[]
}

/** Write the whole evidence folder at once: an interrupted run leaves no half record. */
export function store({ folder, record, causes, visits, secrets }: Recorded): void {
  const draft = folder + '.parcial'
  mkdirSync(draft, { recursive: true })
  save(join(draft, 'medida.json'), record)
  writeFileSync(join(draft, 'causas.md'), causes)
  for (const { visit, run } of visits)
    writeFileSync(
      join(draft, `bruto-${visit.tipo}-${visit.numero}.json.gz`),
      gzipSync(JSON.stringify(deepMask(run.report, secrets))),
    )
  renameSync(draft, folder)
}
