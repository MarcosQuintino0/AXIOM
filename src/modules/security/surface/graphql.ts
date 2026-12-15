import type { GraphqlOp, SourceFile } from './types.js'

const BLOCK = /(?:extend\s+)?type\s+(Query|Mutation|Subscription)\b[^{]*\{([\s\S]*?)\n\s*\}/g
const FIELD = /^\s*(\w+)\s*(?:\(([^)]*)\))?\s*:/
const AUTH_DIRECTIVE =
  /@(?:auth|hasRole|requires\w*|authenticated|isAuthenticated|authorized|permission\w*|private|skip)\b/gi
const RESOLVER_BLOCK = /\b(Query|Mutation|Subscription)\s*[:=]\s*\{/
const RESOLVER_NAME = /^\s*(?:async\s+)?(\w+)\s*(?::|\(|,\s*$)/

function lineOf(text: string, offset: number) {
  let line = 1
  for (
    let index = text.indexOf('\n');
    index >= 0 && index < offset;
    index = text.indexOf('\n', index + 1)
  )
    line++
  return line
}

function schemaOps(file: SourceFile): GraphqlOp[] {
  const ops: GraphqlOp[] = []
  for (const block of file.text.matchAll(BLOCK)) {
    const start = lineOf(file.text, block.index)
    ;(block[2] ?? '').split('\n').forEach((line, offset) => {
      const field = FIELD.exec(line)
      if (!field?.[1] || line.trim().startsWith('#')) return
      ops.push({
        operation: block[1] ?? 'Query',
        name: field[1],
        args: (field[2] ?? '').replace(/\s+/g, ' ').slice(0, 80),
        file: file.path,
        line: start + offset,
        auth: [...line.matchAll(AUTH_DIRECTIVE)].map((found) => found[0]),
        source: 'schema',
      })
    })
  }
  return ops
}

function indentOf(line: string) {
  return line.length - line.trimStart().length
}

function resolverOps(file: SourceFile): GraphqlOp[] {
  const ops: GraphqlOp[] = []
  file.lines.forEach((line, index) => {
    const block = RESOLVER_BLOCK.exec(line)
    if (!block?.[1]) return
    const childIndent = indentOf(file.lines[index + 1] ?? '')
    for (let next = index + 1; next < Math.min(file.lines.length, index + 150); next++) {
      const body = file.lines[next] ?? ''
      if (body.trim() && indentOf(body) <= indentOf(line)) break
      const name = indentOf(body) === childIndent ? RESOLVER_NAME.exec(body)?.[1] : undefined
      if (name)
        ops.push({
          operation: block[1],
          name,
          args: '',
          file: file.path,
          line: next + 1,
          auth: [],
          source: 'resolver',
        })
    }
  })
  return ops
}

/** List GraphQL operations from SDL files, SDL strings and resolver maps. */
export function graphqlOps(file: SourceFile): GraphqlOp[] {
  if (file.lang === 'config') return []
  const hasSchema = /\btype\s+(?:Query|Mutation|Subscription)\b/.test(file.text)
  const hasResolvers = file.lang !== 'graphql' && /\b(?:Query|Mutation)\s*[:=]\s*\{/.test(file.text)
  return [...(hasSchema ? schemaOps(file) : []), ...(hasResolvers ? resolverOps(file) : [])]
}
