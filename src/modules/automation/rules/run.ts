import { join } from 'node:path'

import { boundedText } from '../../../context/safety.js'
import { digest } from '../../../core/shared/hash.js'
import { manifestBytes, readMapJson } from '../../product-map/files.js'
import { strictJson } from '../json.js'
import { inventoryCases } from '../standards/inventory.js'
import { parseManifest } from './manifest.js'
import type { ResolvedRule, RuleFinding } from './model.js'
import { entryState } from './paths.js'
import { renderCatalog } from './render.js'
import { resolveRules } from './resolve.js'

export interface RulesOptions {
  operation: 'render' | 'check'
  manifest: string
  project: { path: string; profile?: string; specRoot?: string }
}

const DOCUMENT_FINDINGS = {
  missing: ['document-missing', 'The catalog document does not exist; render and save it'],
  outdated: ['document-outdated', 'The catalog document differs from the rendered text'],
  unreadable: ['document-unreadable', 'The catalog document is not a readable UTF-8 text file'],
} as const

async function compareDocument(project: string, document: string, markdown: string) {
  const state = entryState(project, document)
  if (state === 'missing') return 'missing'
  if (state === 'unsafe') return 'unreadable'
  try {
    // The decoder already drops a byte order mark.
    const current = await boundedText(join(project, document), manifestBytes)
    return current.replaceAll('\r\n', '\n') === markdown ? 'current' : 'outdated'
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return 'unreadable'
  }
}

async function checkDocument(
  project: string,
  document: string,
  markdown: string,
  findings: RuleFinding[],
) {
  const comparison = await compareDocument(project, document, markdown)
  if (comparison === 'current') return comparison
  const [code, message] = DOCUMENT_FINDINGS[comparison]
  findings.push({ severity: 'blocker', code, message, file: document })
  return comparison === 'unreadable' ? 'outdated' : comparison
}

function statusOf(findings: RuleFinding[]) {
  if (findings.some((item) => item.severity === 'blocker')) return 'invalid'
  return findings.length ? 'attention' : 'complete'
}

function summaryOf(rules: ResolvedRule[]) {
  const count = (mapping: string) => rules.filter((rule) => rule.mapping === mapping).length
  return {
    rules: rules.length,
    mapped: count('mapped'),
    pending: count('pending'),
    uncovered: count('uncovered'),
    cases: rules.reduce((total, rule) => total + rule.cases.length, 0),
  }
}

/** Render the catalog and, for `check`, compare it with the saved document. Nothing is written. */
export async function runRules(root: string, options: RulesOptions) {
  const inventory = inventoryCases(root, options.project)
  const { project } = inventory.selection
  const manifest = parseManifest(await readMapJson(project, options.manifest, strictJson))
  const { document } = manifest
  const { rules, findings } = resolveRules(manifest, inventory)
  const markdown = renderCatalog(manifest, rules)
  if (entryState(project, document) === 'unsafe') {
    const message = 'The document path is linked or is not a regular file'
    findings.push({ severity: 'blocker', code: 'linked-path', message, file: document })
  }
  const documentStatus =
    options.operation === 'check'
      ? await checkDocument(project, document, markdown, findings)
      : undefined
  return {
    schema: 1,
    status: statusOf(findings),
    document,
    markdown,
    markdownHash: digest(markdown),
    summary: summaryOf(rules),
    uncovered: rules.filter((rule) => rule.mapping === 'uncovered').map((rule) => rule.code),
    findings,
    ...(documentStatus && { documentStatus }),
  }
}
