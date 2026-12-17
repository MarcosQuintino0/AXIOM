/** Require an object with named data fields at a JSON boundary. */
export function record(input: unknown, path: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(path + ' must be an object')
  }
  return Object.fromEntries(Object.entries(input))
}

/** Require known fields so misspellings cannot silently remove evidence. */
export function fields(input: unknown, path: string, allowed: readonly string[]) {
  const value = record(input, path)
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(path + '.' + field + ' is unknown')
  }
  return value
}

/** Require a JSON list. */
export function list(input: unknown, path: string): unknown[] {
  if (!Array.isArray(input)) throw new Error(path + ' must be an array')
  return Array.from<unknown>(input)
}

/** Read a nonempty canonical identifier or evidence reference. */
export function label(input: unknown, path: string): string {
  if (typeof input !== 'string' || !input || input.trim() !== input) {
    throw new Error(path + ' must be a nonempty trimmed string')
  }
  return input
}

/** Require one of the protocol's supported values. */
export function choice<const T extends string>(
  input: unknown,
  path: string,
  options: readonly T[],
): T {
  const result = options.find((option) => option === input)
  if (result === undefined) throw new Error(path + ' must be one of ' + options.join(', '))
  return result
}

/** Reject duplicate identities in the declared scope. */
export function unique<T>(items: readonly T[], path: string) {
  const seen = new Set<T>()
  for (const item of items) {
    if (seen.has(item)) throw new Error(path + ' contains a duplicate identity')
    seen.add(item)
  }
}

/** Read a nonnegative finite number and preserve integer precision in counts. */
export function amount(input: unknown, path: string, integer = false) {
  if (
    typeof input !== 'number' ||
    !Number.isFinite(input) ||
    input < 0 ||
    (integer && !Number.isSafeInteger(input))
  ) {
    throw new Error(path + ' must be a nonnegative ' + (integer ? 'safe integer' : 'finite number'))
  }
  return input
}

/** Read a required Boolean result from an independent adjudication. */
export function decision(input: unknown, path: string) {
  if (typeof input !== 'boolean') throw new Error(path + ' must be a boolean')
  return input
}

/** Read mission limits or consumption without mixing time, tokens, rounds and cost. */
export function budget(input: unknown, path: string) {
  const value = fields(input, path, ['minutes', 'tokens', 'rounds', 'attempts', 'cost'])
  return {
    minutes: amount(value.minutes, path + '.minutes'),
    tokens: amount(value.tokens, path + '.tokens', true),
    rounds: amount(value.rounds, path + '.rounds', true),
    attempts: amount(value.attempts, path + '.attempts', true),
    cost: value.cost === undefined ? null : amount(value.cost, path + '.cost'),
  }
}
