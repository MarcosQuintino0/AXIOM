/** The knowledge of one product as a document, in the words that the Biblioteca already shows. */
import type { KnowledgeModel, Rule } from './knowledge-rules.js'

const states: Readonly<Record<Rule['state'], string>> = {
  approved: 'Regra aprovada.',
  hypothesis: 'Ainda não aprovada. Não vale como resultado esperado.',
  divergence: 'Em disputa. Não vale como resultado esperado.',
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
