import { isRecord } from '../../../contracts/record.js'

/** Collects every problem found, so the author can fix them all at once. */
export class Problems {
  readonly list: string[] = []

  add(where: string, message: string): void {
    this.list.push(`${where}: ${message}`)
  }
}

/** Error carrying the whole problem list of a rejected report. */
export class ReportError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Relatório recusado (${problems.length}):\n- ${problems.join('\n- ')}`)
    this.name = 'ReportError'
  }
}

const isTextEntry = (entry: [string, unknown]): entry is [string, string] =>
  typeof entry[1] === 'string'

/** Reads typed fields of one untrusted object, registering a problem for each wrong field. */
export class Fields {
  private readonly data: Record<string, unknown>

  constructor(
    value: unknown,
    readonly where: string,
    readonly problems: Problems,
  ) {
    if (!isRecord(value)) problems.add(where, 'deveria ser um objeto')
    this.data = isRecord(value) ? value : {}
  }

  raw(name: string): unknown {
    return this.data[name]
  }

  has(name: string): boolean {
    return this.data[name] !== undefined && this.data[name] !== null
  }

  text(name: string): string {
    const value = this.data[name]
    if (typeof value === 'string' && value.trim()) return value
    this.problems.add(this.where, `"${name}" precisa ser um texto não vazio`)
    return ''
  }

  number(name: string): number {
    const value = this.data[name]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    this.problems.add(this.where, `"${name}" precisa ser um número`)
    return 0
  }

  flag(name: string): boolean {
    const value = this.data[name]
    if (typeof value === 'boolean') return value
    this.problems.add(this.where, `"${name}" precisa ser verdadeiro ou falso`)
    return false
  }

  choice<Option extends string>(name: string, options: readonly [Option, ...Option[]]): Option {
    const found = options.find((option) => option === this.data[name])
    if (found !== undefined) return found
    this.problems.add(this.where, `"${name}" precisa ser um de: ${options.join(', ')}`)
    return options[0]
  }

  list(name: string): unknown[] {
    const value = this.data[name]
    if (Array.isArray(value)) {
      const items: unknown[] = value
      return items
    }
    this.problems.add(this.where, `"${name}" precisa ser uma lista`)
    return []
  }

  strings(name: string): string[] {
    return this.list(name).map((item, index) => {
      if (typeof item === 'string' && item.trim()) return item
      this.problems.add(this.where, `"${name}[${index}]" precisa ser um texto não vazio`)
      return ''
    })
  }

  texts(name: string): Record<string, string> {
    const value = this.data[name]
    const entries = isRecord(value) ? Object.entries(value) : undefined
    if (entries?.every(isTextEntry)) return Object.fromEntries(entries)
    this.problems.add(this.where, `"${name}" precisa ser um objeto de textos`)
    return {}
  }

  child(name: string): Fields {
    return new Fields(this.data[name], `${this.where}.${name}`, this.problems)
  }

  children(name: string): Fields[] {
    return this.list(name).map(
      (item, index) => new Fields(item, `${this.where}.${name}[${index}]`, this.problems),
    )
  }
}
