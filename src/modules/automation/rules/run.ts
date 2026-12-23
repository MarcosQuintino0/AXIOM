import { isRecord } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { readMapJson } from '../../product-map/files.js'
import { strictJson } from '../json.js'
import { inventoryCases } from '../standards/inventory.js'
import { runCatalog } from './catalog-run.js'
import { checkDocument, statusOf, summaryOf } from './compare.js'
import { parseManifest } from './manifest.js'
import { entryState } from './paths.js'
import { renderCatalog } from './render.js'
import { resolveRules } from './resolve.js'

export interface RulesOptions {
  operation: 'render' | 'check'
  manifest: string
  project: { path: string; profile?: string; specRoot?: string }
}

// A `schema: 2` value without any of its own fields is still a mistyped `schema: 1` manifest.
function isCatalog(input: unknown) {
  return isRecord(input) && input.schema === 2 && ('domains' in input || 'coverage' in input)
}

/** Read the inventory and the manifest once, then run the format that the manifest declares. */
export async function runManifest(root: string, options: RulesOptions): Promise<unknown> {
  const inventory = inventoryCases(root, options.project)
  const input = await readMapJson(inventory.selection.project, options.manifest, strictJson)
  return isCatalog(input)
    ? runCatalog(inventory, input, options)
    : runRules(inventory, input, options)
}

/** Render the `schema: 1` page and, for `check`, compare it with the saved file. */
export async function runRules(
  inventory: ReturnType<typeof inventoryCases>,
  input: unknown,
  options: RulesOptions,
) {
  const { project } = inventory.selection
  const manifest = parseManifest(input)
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
