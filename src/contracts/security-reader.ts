import { isRecord } from './record.js'

/** Collects every validation problem with its path so an operator can fix a file in one pass. */
export class Reader {
  private constructor(
    private readonly data: Record<string, unknown>,
    private readonly path: string,
    readonly errors: string[],
  ) {}

  /** Start reading at the document root. A non-object root is reported and read as empty. */
  static root(value: unknown, label: string, errors: string[]): Reader {
    if (!isRecord(value)) errors.push(label + ': esperado um objeto')
    return new Reader(isRecord(value) ? value : {}, label, errors)
  }

  private fail(key: string, expected: string) {
    this.errors.push(this.path + '.' + key + ': ' + expected)
  }

  /** Read a text field. Optional fields yield an empty string when absent. */
  text(key: string, optional = false): string {
    const value = this.data[key]
    if (typeof value === 'string' && value.trim()) return value
    if (!(optional && value === undefined)) this.fail(key, 'texto obrigatório')
    return ''
  }

  /** Read a text field that may be absent. */
  maybeText(key: string): string | undefined {
    return this.data[key] === undefined ? undefined : this.text(key)
  }

  /** Read a boolean that may be absent. */
  maybeBoolean(key: string): boolean | undefined {
    const value = this.data[key]
    if (value !== undefined && typeof value !== 'boolean') this.fail(key, 'verdadeiro ou falso')
    return typeof value === 'boolean' ? value : undefined
  }

  /** Read an integer or null. */
  nullableInteger(key: string): number | null {
    const value = this.data[key]
    if (value === null) return null
    return this.number(key, -1e9, 1e9)
  }
  /** Read one of a fixed set of words. */
  oneOf<T extends string>(key: string, allowed: readonly T[]): T {
    const value = this.data[key]
    const found = allowed.find((item) => item === value)
    if (found === undefined) this.fail(key, 'use um destes valores: ' + allowed.join(', '))
    return found ?? allowed[0]!
  }

  /** Read a list of non-empty texts. */
  texts(key: string, { optional = false, min = 0 } = {}): string[] {
    const value = this.data[key]
    if (value === undefined && optional) return []
    const items: unknown[] | undefined = Array.isArray(value) ? value : undefined
    if (!items || items.length < min || !items.every((item) => typeof item === 'string' && item)) {
      this.fail(key, 'lista de textos' + (min ? ' com pelo menos ' + min + ' item' : ''))
      return []
    }
    return items.filter((item): item is string => typeof item === 'string')
  }

  /** Read a finite number inside an inclusive range. */
  number(key: string, min: number, max: number): number {
    const value = this.data[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max)
      return value
    this.fail(key, 'número entre ' + min + ' e ' + max)
    return min
  }

  /** Read an optional finite number inside an inclusive range. */
  maybeNumber(key: string, min: number, max: number): number | undefined {
    return this.data[key] === undefined ? undefined : this.number(key, min, max)
  }

  /** Read a nested object. */
  child(key: string): Reader {
    const value = this.data[key]
    if (!isRecord(value)) this.fail(key, 'objeto obrigatório')
    return new Reader(isRecord(value) ? value : {}, this.path + '.' + key, this.errors)
  }

  /** Read a nested object that may be absent. */
  maybeChild(key: string): Reader | undefined {
    return this.data[key] === undefined ? undefined : this.child(key)
  }

  /** Read every element of a list with its own reader. */
  each<T>(key: string, build: (item: Reader) => T, optional = false): T[] {
    const value = this.data[key]
    if (value === undefined && optional) return []
    if (!Array.isArray(value)) {
      this.fail(key, 'lista obrigatória')
      return []
    }
    return value.map((item, index) =>
      build(Reader.root(item, this.path + '.' + key + '[' + index + ']', this.errors)),
    )
  }
}

/** Throw one error that lists all collected problems. */
export function failOnErrors(label: string, errors: readonly string[]): void {
  if (errors.length) throw new Error(label + ' inválido:\n- ' + errors.slice(0, 40).join('\n- '))
}
