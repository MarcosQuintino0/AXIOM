import { safeRelative } from '../../../context/safety.js'
import { digest } from '../../../core/shared/hash.js'
import type { inventoryCases } from '../standards/inventory.js'
import { catalogFindings } from './catalog-checks.js'
import { parseCatalog } from './catalog-manifest.js'
import { renderCoverage, renderRules } from './catalog-render.js'
import { checkDocument, statusOf, summaryOf } from './compare.js'
import type { CatalogManifest, ResolvedCatalogRule, RuleFinding } from './model.js'
import { entryState } from './paths.js'
import { renderReferences } from './references.js'
import { resolveRules } from './resolve.js'
import type { RulesOptions } from './run.js'

interface Output {
  path: string
  kind: 'rules' | 'coverage' | 'references'
  content: string
  hash: string
  status?: 'current' | 'outdated' | 'missing'
}

function outputsOf(manifest: CatalogManifest, rules: ResolvedCatalogRule[]) {
  const output = (path: string, kind: Output['kind'], content: string): Output => ({
    path,
    kind,
    content,
    hash: digest(content),
  })
  const { document, coverage, references } = manifest
  return [
    output(document, 'rules', renderRules(manifest, rules)),
    output(coverage, 'coverage', renderCoverage(manifest, rules)),
    ...(references ? [output(references, 'references', renderReferences(manifest))] : []),
  ]
}

async function inspect(
  project: string,
  output: Output,
  operation: RulesOptions['operation'],
  findings: RuleFinding[],
) {
  if (entryState(project, output.path) === 'unsafe') {
    const message = 'The generated file path is linked or is not a regular file'
    findings.push({ severity: 'blocker', code: 'linked-path', message, file: output.path })
  }
  if (operation === 'check')
    output.status = await checkDocument(project, output.path, output.content, findings)
}

/** Render every `schema: 2` file and, for `check`, compare each one. Nothing is written. */
export async function runCatalog(
  inventory: ReturnType<typeof inventoryCases>,
  input: unknown,
  options: RulesOptions,
) {
  const { project } = inventory.selection
  const manifest = parseCatalog(input)
  const { rules, findings } = resolveRules(manifest, inventory)
  findings.push(...catalogFindings(manifest, safeRelative(options.manifest) || options.manifest))
  const outputs = outputsOf(manifest, rules)
  for (const output of outputs) await inspect(project, output, options.operation, findings)
  return {
    schema: 2 as const,
    status: statusOf(findings),
    document: manifest.document,
    summary: summaryOf(rules),
    uncovered: rules.filter((rule) => rule.mapping === 'uncovered').map((rule) => rule.code),
    outputs,
    findings,
  }
}
