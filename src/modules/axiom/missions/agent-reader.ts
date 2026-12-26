/* Readers of values written by an agent. Every refusal says where the problem is. */
import { isRecord } from '../../../contracts/record.js'

/** An answer outside of the contract. The message is shown to the person and to the agent. */
export class InvalidAnswer extends Error {}

export type Fields = Record<string, unknown>

/** Read an object that has only the allowed fields. */
export function fieldsOf(value: unknown, path: string, allowed: readonly string[]): Fields {
  if (!isRecord(value)) throw new InvalidAnswer(`${path} precisa ser um objeto.`)
  const extra = Object.keys(value).find((name) => !allowed.includes(name))
  if (extra !== undefined) throw new InvalidAnswer(`${path} tem um campo fora do contrato.`)
  return value
}

/** Read a text that is not empty. */
export function textOf(value: unknown, path: string, max = 12_000): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new InvalidAnswer(`${path} precisa ser um texto preenchido.`)
  if (value.length > max) throw new InvalidAnswer(`${path} passa de ${max} caracteres.`)
  return value
}

/** Read an integer inside a closed interval. */
export function integerOf(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new InvalidAnswer(`${path} precisa ser um número inteiro de ${min} a ${max}.`)
  return value
}

/** Read a boolean. */
export function flagOf(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new InvalidAnswer(`${path} precisa ser true ou false.`)
  return value
}

/** Read one word of a closed list. */
export function wordOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  const found = allowed.find((entry) => entry === value)
  if (found === undefined)
    throw new InvalidAnswer(`${path} precisa ser um destes valores: ${allowed.join(', ')}.`)
  return found
}

/** Read a list with a limited size. */
export function listOf<T>(
  value: unknown,
  path: string,
  [min, max]: readonly [number, number],
  read: (entry: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    throw new InvalidAnswer(`${path} precisa ser uma lista com ${min} a ${max} itens.`)
  return value.map((entry: unknown, index) => read(entry, `${path}[${index}]`))
}
