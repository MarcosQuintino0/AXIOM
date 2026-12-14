interface CsvField {
  value: string
  end: number
}

function isDelimiter(char: string): boolean {
  return char === ',' || char === '\n' || char === '\r'
}

function quotedField(csv: string, start: number): CsvField {
  let value = ''
  for (let index = start + 1; index < csv.length; index++) {
    const char = csv.charAt(index)
    if (char !== '"') {
      value += char
      continue
    }
    if (csv[index + 1] === '"') {
      value += char
      index++
      continue
    }
    const end = index + 1
    if (end < csv.length && !isDelimiter(csv.charAt(end))) throw new Error('Invalid CSV quoting')
    return { value, end }
  }
  throw new Error('Unclosed CSV field')
}

function csvField(csv: string, start: number): CsvField {
  if (csv[start] === '"') return quotedField(csv, start)
  let end = start
  while (end < csv.length && !isDelimiter(csv.charAt(end))) {
    if (csv[end] === '"') throw new Error('Invalid CSV quoting')
    end++
  }
  return { value: csv.slice(start, end), end }
}

/** Parses comma-separated fields with doubled quotes, a UTF-8 BOM, and CRLF or LF rows. */
export function parseCsv(source: string): string[][] {
  const csv = source.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  for (let index = 0; index < csv.length;) {
    const { value, end } = csvField(csv, index)
    row.push(value)
    const delimiter = csv[end]
    if (delimiter === ',') {
      index = end + 1
      if (index === csv.length) row.push('')
      continue
    }
    rows.push(row)
    row = []
    index = end + (delimiter === '\r' && csv[end + 1] === '\n' ? 2 : 1)
  }
  if (row.length) rows.push(row)
  return rows
}
