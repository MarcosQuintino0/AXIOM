import { readKnowledge, readKnowledgeScope } from '../../../../context/knowledge/index.js'
import { readCollection } from '../../../../context/knowledge/onboarding.js'
import { identifier } from '../../../../context/knowledge/validation.js'
import { requireThat as check } from '../../../../core/shared/assertions.js'
import { readMapJson } from '../../../product-map/files.js'
import { fields, list, relativePath, text } from '../../input-fields.js'
import { exactJson } from '../exact.js'
import type { EvidenceRun, MaintenanceContext } from '../model.js'
import { loadMaintenance } from '../request.js'
import { assessCriteria } from './criteria.js'
import type { CriterionLink, ExchangeContext, ExchangeRequest } from './model.js'

const REQUIRED = [
  'schema',
  'maintenance',
  'scope',
  'catalog',
  'delivery',
  'source',
  'responsible',
  'reviewer',
]
const SOURCE = /^[a-z0-9][a-z0-9-]{0,39}$/
const DIGEST = /^[a-f0-9]{64}$/

/** Compare people's names regardless of compatibility forms, surrounding spaces and case. */
function person(name: string) {
  return name.normalize('NFKC').trim().toLowerCase()
}

function name(value: unknown, where: string) {
  check(identifier(value), where + ' must be an identifier without spaces')
  return value
}

function link(value: unknown, where: string): CriterionLink {
  const data = fields(value, where, ['rule', 'revision', 'record', 'digest'])
  const { record, digest } = data
  check(identifier(record), where + '.record must be a knowledge record ID')
  check(
    typeof digest === 'string' && DIGEST.test(digest),
    where + '.digest must be 64 lowercase hexadecimal characters',
  )
  return {
    rule: text(data.rule, where + '.rule', 80),
    revision: text(data.revision, where + '.revision', 80),
    record,
    digest,
  }
}

function parseLinks(value: unknown) {
  const links = list(value === undefined ? [] : value, 'links', 2000).map((item, index) =>
    link(item, 'links[' + index + ']'),
  )
  check(new Set(links.map(({ rule }) => rule)).size === links.length, 'links repeats a rule')
  return links
}

/** Validate the closed format of one exchange request. Paths stay relative to the QA root. */
export function parseExchange(value: unknown): ExchangeRequest {
  const data = fields(value, 'exchange', REQUIRED, ['links'])
  check(data.schema === 1, 'exchange schema must be 1')
  const { source } = data
  check(
    typeof source === 'string' && SOURCE.test(source),
    'source must have 1 to 40 lowercase letters, digits or hyphens, not starting with a hyphen',
  )
  // The prefix names a folder of the proposed inputs, so private and reserved names fail here.
  relativePath('inputs/' + source, 'source')
  const responsible = name(data.responsible, 'responsible')
  const reviewer = name(data.reviewer, 'reviewer')
  check(person(reviewer) !== person(responsible), 'reviewer must differ from responsible')
  return {
    maintenance: relativePath(data.maintenance, 'maintenance'),
    scope: relativePath(data.scope, 'scope'),
    catalog: relativePath(data.catalog, 'catalog'),
    delivery: text(data.delivery, 'delivery', 500),
    source,
    responsible,
    reviewer,
    links: parseLinks(data.links),
  }
}

function evaluatedRun({ current }: MaintenanceContext): EvidenceRun {
  check(current, 'The maintenance request must declare the current evidence')
  check(
    current.freshness === 'current',
    'The maintenance request must declare in `under` the delivery and test revision ' +
      'of the evidence under evaluation',
  )
  return current
}

function checkAgreement(
  { request, maintenance, view }: Omit<ExchangeContext, 'run' | 'criteria' | 'revoked'>,
  run: EvidenceRun,
) {
  const { scope, delivery } = run.batch
  check(
    scope.organization === view.organization && scope.product === view.product,
    'The evidence belongs to another organization or product than the knowledge scope',
  )
  check(delivery === request.delivery, 'The evidence is of another delivery than the request')
  check(
    person(request.reviewer) !== person(maintenance.requirements.author),
    'reviewer must differ from the author of the requirements',
  )
  const rules = new Set(maintenance.catalog.rules.map(({ code }) => code))
  const unknown = request.links.findIndex(({ rule }) => !rules.has(rule))
  check(unknown < 0, 'links[' + unknown + '].rule is not in the suite catalog')
}

/**
 * Load the two sides of one exchange without writing anything. The knowledge grant is read first,
 * so a blind or incomplete grant is refused before the catalog, the collection or the suite.
 */
export async function loadExchange(root: string, path: string): Promise<ExchangeContext> {
  const request = parseExchange(await readMapJson(root, path, exactJson))
  const scope = readKnowledgeScope(root, request.scope)
  const view = readCollection(root, scope, request.catalog)
  // The full grant is used because a revoked source may have left the catalog.
  const revoked = readKnowledge(root, scope)
    .gaps.filter(({ reason }) => reason === 'revoked')
    .map(({ source }) => source)
  const maintenance = await loadMaintenance(root, request.maintenance)
  const run = evaluatedRun(maintenance)
  checkAgreement({ request, maintenance, view }, run)
  const criteria = assessCriteria(maintenance, request.links, view)
  return { request, maintenance, run, view, revoked, criteria }
}
