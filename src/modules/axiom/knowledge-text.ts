/** The knowledge of one product as a document, in the words that the Biblioteca already shows. */
import type { KnowledgeModel, Rule } from './knowledge-rules.js'

/** Written beside everything that nobody approved yet. */
const worthless = 'Não vale como resultado esperado.'
const old = 'Regra vencida:'
/** Whether this part of the document is a rule that no longer holds. */
export const isStale = (text: string) => text.includes(old)

const states: Readonly<Record<Rule['state'], string>> = {
  approved: 'Regra aprovada.',
  hypothesis: `Ainda não aprovada. ${worthless}`,
  divergence: `Em disputa. ${worthless}`,
}

function ruleText({ title, state, stale, approved, hypothesis, observed, contests }: Rule) {
  const statement = approved ?? hypothesis
  return [
    `## ${title}`,
    statement?.text,
    [
      stale ? `${old} ela mudou ou a fonte não existe mais. ${worthless}` : states[state],
      ...contests,
      ...observed.map(({ text }) => `Observado: ${text}`),
      statement && `Fonte: ${statement.origin}.`,
    ]
      .filter(Boolean)
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')
}

const plainName = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')

/**
 * Rules of the product by file, one for each area, saying which ones a person approved. A stale one
 * stays in sight and worth nothing, because without it nobody would know that the rule changed.
 */
export function knowledgeFiles({ rules }: Pick<KnowledgeModel, 'rules'>): Map<string, string> {
  const byArea = Map.groupBy(rules, ({ area }) => area?.trim() || 'geral')
  const files = new Map<string, string>()
  for (const [area, own] of byArea) {
    const name = `${plainName(area) || 'geral'}.md`
    const text = [`# Regras do produto: ${area}`, ...own.map(ruleText)].join('\n\n') + '\n'
    files.set(name, (files.get(name) ?? '') + text)
  }
  return files
}

/** The same document with only what a person approved. Each line stays in its place. */
export const approvedOnly = (text: string) =>
  text
    .split(/^(?=## )/m)
    .map((rule) => (rule.includes(worthless) ? rule.replaceAll(/[^\n]/g, '') : rule))
    .join('')
    .replaceAll(/^Observado: .*$/gm, '')
