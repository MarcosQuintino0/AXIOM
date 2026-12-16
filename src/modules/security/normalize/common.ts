import { isRecord } from '../../../contracts/record.js'
import type { Candidate, Severity } from '../../../contracts/security.js'
import { maskSecrets } from '../mask.js'
import { normaliseCwe, owaspFor } from '../owasp.js'

export type Raw = Record<string, unknown>

/** Parse JSON text. Invalid or empty text yields undefined so a failed tool never crashes triage. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return undefined
  }
}

/** Read a property as text, or an empty string. */
export function str(source: unknown, key: string): string {
  const value = isRecord(source) ? source[key] : undefined
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
}

/** Read a property as an array of objects. */
export function records(source: unknown, key: string): Raw[] {
  const value = isRecord(source) ? source[key] : undefined
  return Array.isArray(value) ? value.filter(isRecord) : []
}

/** Read a property as an object. */
export function child(source: unknown, key: string): Raw {
  const value = isRecord(source) ? source[key] : undefined
  return isRecord(value) ? value : {}
}

/** Read a property as an array of texts. */
export function strings(source: unknown, key: string): string[] {
  const value = isRecord(source) ? source[key] : undefined
  if (typeof value === 'string') return [value]
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

/** Map the vocabularies of the different tools to one severity scale. */
export function severityOf(label: string): Severity {
  const text = label.toLowerCase()
  if (/crit/.test(text)) return 'critica'
  if (/high|alta|error/.test(text)) return 'alta'
  if (/medium|média|media|warning|moderate/.test(text)) return 'media'
  if (/low|baixa/.test(text)) return 'baixa'
  return 'info'
}

type Draft = Omit<Candidate, 'id' | 'categoria' | 'ocorrencias' | 'cwe'> & {
  cwe?: readonly string[]
  owaspHint?: string
  ocorrencias?: number
}

/** Complete a candidate: normalise CWE and OWASP, mask secrets and bound the text size. */
export function candidate(draft: Draft): Candidate {
  const { cwe = [], owaspHint = '', ocorrencias = 1, ...rest } = draft
  const cwes = normaliseCwe(cwe)
  return {
    ...rest,
    endpoint: rest.endpoint === undefined ? undefined : maskSecrets(rest.endpoint),
    id: '',
    cwe: cwes,
    categoria: owaspFor(cwes, owaspHint),
    ocorrencias,
    descricao: maskSecrets(rest.descricao).replace(/\s+/g, ' ').slice(0, 300),
    evidencia: maskSecrets(rest.evidencia).replace(/\s+/g, ' ').slice(0, 240),
  }
}
