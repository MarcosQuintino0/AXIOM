/** Words for one SQL statement; the full text stays in the dashboard. */

const actions: [RegExp, string, RegExp][] = [
  [/^\s*select\s+count\s*\(/i, 'Conta registros', /\bfrom\s+([\w."]+)/i],
  [/^\s*(?:select|with)\b/i, 'Busca dados', /\bfrom\s+([\w."]+)/i],
  [/^\s*insert\b/i, 'Grava dados', /\binto\s+([\w."]+)/i],
  [/^\s*update\b/i, 'Altera dados', /\bupdate\s+([\w."]+)/i],
  [/^\s*delete\b/i, 'Apaga dados', /\bfrom\s+([\w."]+)/i],
]

export interface SqlWords {
  acao: string
  /** Main table of the statement; null when it was not recognized. */
  tabela: string | null
}

/** Say what a statement does and to which table, without showing the SQL. */
export function describeSql(sql: string): SqlWords {
  const found = actions.find(([start]) => start.test(sql))
  if (!found) return { acao: 'Outro comando no banco', tabela: null }
  const [, acao, target] = found
  return { acao, tabela: target.exec(sql)?.[1]?.replaceAll('"', '') ?? null }
}
