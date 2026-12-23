import { join } from 'node:path'

import { boundedText } from '../../../context/safety.js'
import { manifestBytes } from '../../product-map/files.js'
import type { ResolvedRule, RuleFinding } from './model.js'
import { entryState } from './paths.js'

const DOCUMENT_FINDINGS = {
  missing: ['document-missing', 'The catalog document does not exist; render and save it'],
  outdated: ['document-outdated', 'The catalog document differs from the rendered text'],
  unreadable: ['document-unreadable', 'The catalog document is not a readable UTF-8 text file'],
} as const

async function compareDocument(project: string, document: string, content: string) {
  const state = entryState(project, document)
  if (state === 'missing') return 'missing'
  if (state === 'unsafe') return 'unreadable'
  try {
    // The decoder already drops a byte order mark.
    const current = await boundedText(join(project, document), manifestBytes)
    return current.replaceAll('\r\n', '\n') === content ? 'current' : 'outdated'
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return 'unreadable'
  }
}

/** Compare a saved file with its rendered text and record a blocker when they differ. */
export async function checkDocument(
  project: string,
  document: string,
  content: string,
  findings: RuleFinding[],
) {
  const comparison = await compareDocument(project, document, content)
  if (comparison === 'current') return comparison
  const [code, message] = DOCUMENT_FINDINGS[comparison]
  findings.push({ severity: 'blocker', code, message, file: document })
  return comparison === 'unreadable' ? 'outdated' : comparison
}

/** `invalid` with any blocker, `attention` with reviews only, `complete` otherwise. */
export function statusOf(findings: RuleFinding[]) {
  if (findings.some((item) => item.severity === 'blocker')) return 'invalid'
  return findings.length ? 'attention' : 'complete'
}

/** Count rules by mapping state and the cited cases. */
export function summaryOf(rules: ResolvedRule[]) {
  const count = (mapping: string) => rules.filter((rule) => rule.mapping === mapping).length
  return {
    rules: rules.length,
    mapped: count('mapped'),
    pending: count('pending'),
    uncovered: count('uncovered'),
    cases: rules.reduce((total, rule) => total + rule.cases.length, 0),
  }
}
