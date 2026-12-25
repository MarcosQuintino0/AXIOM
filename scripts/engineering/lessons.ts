import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { requireThat as check } from '../../src/core/shared/assertions.js'
import { skillFolder } from '../skill-sources.js'

function field(lines: string[], key: string) {
  const prefix = '- ' + key + ' · '
  const values = lines.filter((line) => line.startsWith(prefix))
  const value = values[0]?.slice(prefix.length).trim()
  check(values.length === 1 && value, 'Missing or repeated field: ' + key)
  return value
}

function evidence(root: string, lines: string[]) {
  const link = field(lines, 'Evidência')
  const name = /^\[Relatório\]\(\.\.\/results\/([a-z0-9-]+\.md)\)$/.exec(link)?.[1]
  check(name, 'Expected a local result')
  const path = join(root, 'evals/results', name)
  const quote = field(lines, 'Trecho')
  check(
    lstatSync(path).isFile() && quote.length >= 16 && readFileSync(path, 'utf8').includes(quote),
    'Unverified excerpt: ' + name,
  )
  return 'evals/results/' + name
}

function lesson(root: string, file: string) {
  const path = join(root, 'evals/aprendizados', file)
  check(
    /^(APR-\d{4}|\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\.md$/.test(file) && lstatSync(path).isFile(),
    'Invalid lesson file',
  )
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean)
  const id = file.slice(0, -3)
  const prefix = '# ' + id + ' · '
  const title = lines.shift()
  check(
    title && title.startsWith(prefix) && title.slice(prefix.length).trim() && lines.length === 11,
    'Invalid lesson: ' + id,
  )
  check(field(lines, 'Visibilidade') === 'interna', 'Private material is forbidden')
  const state = field(lines, 'Estado')
  check(['observação', 'suspensa'].includes(state), 'Invalid state')
  const skills = field(lines, 'Escopo').split(' ')
  for (const skill of skills) {
    check(
      /^qa-[a-z0-9-]+$/.test(skill) &&
        lstatSync(join(skillFolder(root, skill), 'SKILL.md')).isFile(),
      'Unknown skill',
    )
  }
  return {
    id,
    title: title.slice(prefix.length),
    state,
    skills,
    action: field(lines, 'Intervenção'),
    comparison: field(lines, 'Comparação'),
    result: field(lines, 'Resultado'),
    cost: field(lines, 'Custo'),
    limits: field(lines, 'Limites'),
    review: field(lines, 'Revisão'),
    source: evidence(root, lines),
  }
}

/** Build a deterministic internal catalog. Never read a product knowledge base. */
export function catalog(root: string) {
  return readdirSync(join(root, 'evals/aprendizados'))
    .sort()
    .filter((file) => file !== 'README.md')
    .map((file) => lesson(root, file))
    .filter((item) => item.state === 'observação')
}

/** Restrict suggestions to the named skill and prefer matching terms. */
export function suggest(items: ReturnType<typeof catalog>, skill: string, query: string) {
  const terms = new Set(query.toLowerCase().match(/[\p{L}\d]+/gu))
  const eligible = items.filter((item) => item.skills.includes(skill))
  return eligible
    .map((item) => {
      const content = [item.title, item.action, item.comparison, item.result]
        .join(' ')
        .toLowerCase()
      return { item, score: [...terms].filter((term) => content.includes(term)).length }
    })
    .filter((row) => !terms.size || row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((row) => row.item)
}
