const selectList = /^(\s*select\s+(?:distinct\s+)?)([\s\S]+?)(\s+from\s[\s\S]*)$/i
/** Column lists shorter than this stay as they are: they may be the very change being proposed. */
const longList = 120
const longText = 320

/** Commas outside parentheses, plus one. */
function columns(list: string): number {
  let depth = 0
  let total = 1
  for (const char of list) {
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (char === ',' && depth === 0) total += 1
  }
  return total
}

/** Thousands of `$1,$2,...` say nothing but how many values were sent. */
const parameterList = /\(\s*\$\d+(?:\s*,\s*\$\d+){9,}\s*\)/g

/** Shorten a statement for reading: a long select list becomes its column count. */
export function abbreviateSql(sql: string): { texto: string; abreviado: boolean } {
  const compact = sql.replace(parameterList, (list) => `(${columns(list.slice(1, -1))} valores)`)
  const match = selectList.exec(compact)
  const list = match?.[2] ?? ''
  const short =
    match && list.length > longList
      ? `${match[1]}... (${columns(list)} colunas) ...${match[3]}`
      : compact
  const texto = short.length > longText ? `${short.slice(0, longText)} ...` : short
  return { texto, abreviado: texto !== sql }
}
