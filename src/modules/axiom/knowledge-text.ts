/** The knowledge of one product as a document, in the words that the Biblioteca already shows. */
import type { KnowledgeModel, Rule } from './knowledge-rules.js'

/** Written beside everything that nobody approved yet. */
const worthless = 'Não vale como resultado esperado.'

const states: Readonly<Record<Rule['state'], string>> = {
  approved: 'Regra aprovada.',
  hypothesis: `Ainda não aprovada. ${worthless}`,
  divergence: `Em disputa. ${worthless}`,
}

function ruleText({ title, state, approved, hypothesis, observed, contests }: Rule) {
  const statement = approved ?? hypothesis
  return [
    `## ${title}`,
    statement?.text,
    [
      states[state],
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

/** Rules of the product, saying which ones a person approved. A stale one is left out. */
export const knowledgeText = ({ rules }: KnowledgeModel) =>
  ['# Regras do produto', ...rules.filter(({ stale }) => !stale).map(ruleText)].join('\n\n') + '\n'

/** The same document with only what a person approved. Each line stays in its place. */
export const approvedOnly = (text: string) =>
  text
    .split(/^(?=## )/m)
    .map((rule) => (rule.includes(worthless) ? rule.replaceAll(/[^\n]/g, '') : rule))
    .join('')
    .replaceAll(/^Observado: .*$/gm, '')
