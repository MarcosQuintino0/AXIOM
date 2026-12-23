import type { CatalogManifest, CatalogRule } from './model.js'

const WIDTH = 100
const HEADER = '/** Gerado por qa automation rules render. Altere o manifesto e gere de novo. */'

// Prettier keeps single quotes unless the text has more single than double quotes.
function literal(value: string) {
  const count = (mark: string) => value.split(mark).length - 1
  const quote = count("'") > count('"') ? '"' : "'"
  const body = value.replace(/[\\'"\p{Cc}\p{Zl}\p{Zp}]/gu, (char) => {
    if (char === '\\') return '\\\\'
    if (char === '"' || char === "'") return char === quote ? '\\' + char : char
    return '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  })
  return quote + body + quote
}

// Break after the colon when the line would not fit, as Prettier does.
function property(indent: string, key: string, value: string) {
  const line = indent + key + ': ' + value + ','
  return [...line].length <= WIDTH ? [line] : [indent + key + ':', indent + '  ' + value + ',']
}

function entry(rule: CatalogRule) {
  return [
    '  ' + rule.name + ': {',
    ...property('    ', 'codigo', literal(rule.code)),
    ...(rule.alias ? property('    ', 'apelido', literal(rule.alias)) : []),
    ...property('    ', 'descricao', literal(rule.description)),
    '  },',
  ]
}

function constant(name: string, lines: string[]) {
  if (!lines.length) return ['export const ' + name + ' = {} as const', '']
  return ['export const ' + name + ' = {', ...lines, '} as const', '']
}

function codeType(codes: string[]) {
  const head = 'export type CodigoDeRegra ='
  const union = codes.join(' | ')
  if ([...(head + ' ' + union)].length <= WIDTH) return [head + ' ' + union]
  if ([...union].length + 2 <= WIDTH) return [head, '  ' + union]
  return [head, ...codes.map((code) => '  | ' + code)]
}

/** Generate the typed references. Manifest text only ever appears inside escaped literals. */
export function renderReferences({ domains, rules }: CatalogManifest) {
  const constants = domains.flatMap(({ key }) =>
    constant(key, rules.filter((rule) => rule.domain === key).flatMap(entry)),
  )
  const aliases = rules.flatMap((rule) =>
    rule.alias ? property('  ', rule.alias, rule.domain + '.' + rule.name) : [],
  )
  const lines = [
    HEADER,
    '',
    ...constants,
    ...(aliases.length ? constant('REGRAS', aliases) : []),
    ...codeType(rules.map((rule) => literal(rule.code))),
  ]
  return lines.join('\n') + '\n'
}
