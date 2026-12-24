import type { Stage } from './analysis.js'

export interface Check {
  name: string
  expected: string
  actual: string
  repeat: string
  /** Status as recorded. It is never recalculated here. */
  status: 'passed' | 'failed' | 'unknown'
  steps: string[]
}

const executionStage = 4
const reproductionStage = 5
const fields = ['Esperado: ', 'Observado: ', 'Repetição: ', 'Status registrado: ']
const statuses = new Map<string, Check['status']>([
  ['aprovado', 'passed'],
  ['reprovado', 'failed'],
  ['inconclusivo', 'unknown'],
])
const reference = /^Observação (\d+) \((.*)\)$/s

function observation(lines: string[], position: number): Check | undefined {
  const [head = '', ...rest] = lines
  const found = reference.exec(head)
  if (found?.[1] !== String(position + 1) || rest.length !== fields.length) return undefined
  if (!fields.every((prefix, index) => rest[index]?.startsWith(prefix))) return undefined
  const [expected = '', actual = '', repeat = '', label = ''] = rest.map((line, index) =>
    line.slice(fields[index]?.length),
  )
  const status = statuses.get(label)
  if (!status) return undefined
  return { name: found[2] ?? '', expected, actual, repeat, status, steps: [] }
}

function observations(lines: string[]) {
  const size = fields.length + 1
  if (!lines.length || lines.length % size !== 0) return undefined
  const read: Check[] = []
  for (let start = 0; start < lines.length; start += size) {
    const check = observation(lines.slice(start, start + size), read.length)
    if (!check) return undefined
    read.push(check)
  }
  return read
}

/** Attach the numbered steps that follow each observation's reference line. */
function reproduce(checks: Check[], lines: string[]) {
  let position = 0
  for (const [index, check] of checks.entries()) {
    if (lines[position++] !== `Observação ${index + 1} (${check.name})`) return false
    if (lines[position] === 'Passos não registrados.') position++
    for (;;) {
      const prefix = check.steps.length + 1 + '. '
      const line = lines[position]
      if (!line?.startsWith(prefix)) break
      check.steps.push(line.slice(prefix.length))
      position++
    }
  }
  return position === lines.length
}

/**
 * Structured reading of the recorded execution and reproduction stages. Undefined means the
 * record has another shape (legacy or without observations): show its plain text instead.
 */
export function checks(record: { stages: Stage[] }): Check[] | undefined {
  const read = observations(record.stages[executionStage]?.lines ?? [])
  const steps = record.stages[reproductionStage]?.lines
  if (!read || (steps && !reproduce(read, steps))) return undefined
  return read
}
