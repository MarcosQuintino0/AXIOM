type Scalar = string | number | boolean | null

/** Escape user-provided data as a single JavaScript literal, including line separators. */
export function literal(value: Scalar | string[]) {
  return JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}
