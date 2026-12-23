import { requireThat as check } from '../../../core/shared/assertions.js'
import { readMapJson } from '../../product-map/files.js'
import { scopeKey } from '../diagnostics/identity.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'
import { parseOperations } from '../risk/input.js'
import { parseCatalog } from '../rules/catalog-manifest.js'
import { resolveRules } from '../rules/resolve.js'
import { inventoryCases } from '../standards/inventory.js'
import { loadCoverage } from './coverage/input.js'
import { loadEvidence, parseEvidenceSource } from './evidence.js'
import { exactJson } from './exact.js'
import type {
  EvidenceRun,
  MaintenanceContext,
  MaintenanceFinding,
  MaintenanceRequest,
  RequirementSet,
  Trial,
} from './model.js'
import { parseApprovals, parseRequirements } from './requirements.js'

const OPTIONAL = [
  'profile',
  'specRoot',
  'operations',
  'inventory',
  'catalog',
  'under',
  'evidence',
  'current',
  'baseline',
  'approvals',
  'coverage',
  'contract',
  'changedFiles',
  'trials',
  'history',
]

function items<T>(value: unknown, where: string, parse: (item: unknown, at: string) => T) {
  return list(value ?? [], where, 2000).map((item, index) => parse(item, where + '[' + index + ']'))
}

function optional<T>(value: unknown, parse: (value: unknown) => T) {
  return value === undefined ? undefined : parse(value)
}

const label = (value: unknown, where: string) => text(value, where, 120)

function trial(value: unknown, where: string): Trial {
  const data = fields(value, where, ['requirement', 'correct', 'defective'], ['control'])
  const result: Trial = {
    requirement: label(data.requirement, where + '.requirement'),
    correct: label(data.correct, where + '.correct'),
    defective: label(data.defective, where + '.defective'),
  }
  if (data.control !== undefined) result.control = label(data.control, where + '.control')
  const used = [result.correct, result.defective, result.control].filter((id) => id !== undefined)
  check(new Set(used).size === used.length, where + ' uses the same evidence twice')
  return result
}

function under(value: unknown) {
  const data = fields(value, 'under', ['delivery', 'testRevision'])
  return {
    delivery: text(data.delivery, 'under.delivery', 500),
    testRevision: text(data.testRevision, 'under.testRevision', 500),
  }
}

function baseline(value: unknown): NonNullable<MaintenanceRequest['baseline']> {
  const data = fields(value, 'baseline', ['evidence', 'requirements'], ['rules'])
  return {
    evidence: label(data.evidence, 'baseline.evidence'),
    requirements: relativePath(data.requirements, 'baseline.requirements'),
    ...(data.rules !== undefined && { rules: relativePath(data.rules, 'baseline.rules') }),
  }
}

function contract(value: unknown) {
  const data = fields(value, 'contract', ['before', 'after'])
  return {
    before: relativePath(data.before, 'contract.before'),
    after: relativePath(data.after, 'contract.after'),
  }
}

/** Drop absent members so that optional properties stay absent instead of undefined. */
function present<T extends object>(value: { [K in keyof T]: T[K] | undefined }) {
  const accepted: Partial<T> = {}
  for (const key in value) {
    const item = value[key]
    if (item !== undefined) accepted[key] = item
  }
  return accepted
}

function optionalPaths(data: Record<string, unknown>) {
  const path = (name: string) => optional(data[name], (value) => relativePath(value, name))
  return present<
    Pick<
      MaintenanceRequest,
      'specRoot' | 'operations' | 'inventory' | 'catalog' | 'approvals' | 'coverage'
    >
  >({
    specRoot: path('specRoot'),
    operations: path('operations'),
    inventory: path('inventory'),
    catalog: path('catalog'),
    approvals: path('approvals'),
    coverage: path('coverage'),
  })
}

function optionalSections(data: Record<string, unknown>) {
  return present<
    Pick<MaintenanceRequest, 'profile' | 'under' | 'current' | 'baseline' | 'contract'>
  >({
    profile: optional(data.profile, (value) =>
      oneOf(value, 'profile', ['api', 'playwright', 'cypress']),
    ),
    under: optional(data.under, under),
    current: optional(data.current, (value) => label(value, 'current')),
    baseline: optional(data.baseline, baseline),
    contract: optional(data.contract, contract),
  })
}

function checkReferences(request: MaintenanceRequest) {
  const ids = request.evidence.map(({ id }) => id)
  check(new Set(ids).size === ids.length, 'evidence repeats an ID')
  const used = [
    ...(request.current ? [request.current] : []),
    ...(request.baseline ? [request.baseline.evidence] : []),
    ...request.history,
    ...request.trials.flatMap(({ correct, defective, control }) => [
      correct,
      defective,
      ...(control ? [control] : []),
    ]),
  ]
  const unknown = used.find((id) => !ids.includes(id))
  check(unknown === undefined, 'The request cites undeclared evidence: ' + unknown)
  check(new Set(request.history).size === request.history.length, 'history repeats evidence')
  check(!request.catalog || request.inventory, 'catalog requires inventory')
}

/** Validate one request that every maintenance operation shares. */
function parseRequest(value: unknown): MaintenanceRequest {
  const data = fields(value, 'request', ['schema', 'project', 'rules', 'requirements'], OPTIONAL)
  check(data.schema === 1, 'request schema must be 1')
  const request: MaintenanceRequest = {
    project: text(data.project, 'project', 500),
    rules: relativePath(data.rules, 'rules'),
    requirements: relativePath(data.requirements, 'requirements'),
    ...optionalPaths(data),
    ...optionalSections(data),
    evidence: items(data.evidence, 'evidence', (item, where) =>
      parseEvidenceSource(item, where, relativePath),
    ),
    changedFiles: items(data.changedFiles, 'changedFiles', relativePath),
    trials: items(data.trials, 'trials', trial),
    history: items(data.history, 'history', label),
  }
  checkReferences(request)
  return request
}

function finding(code: string, message: string, at: Partial<MaintenanceFinding>) {
  return { severity: 'review' as const, code, message, ...at }
}

type Rules = MaintenanceContext['catalog']['rules']

/** Relate every requirement to its rule: unknown codes are refused, stale ones are reported. */
function linkFindings(set: RequirementSet, rules: Rules): MaintenanceFinding[] {
  const byCode = new Map(rules.map((rule) => [rule.code, rule]))
  return [...set.requirements, ...set.transitions].flatMap((item) => {
    const rule = byCode.get(item.rule)
    check(rule, 'Requirement ' + item.id + ' cites a rule that is not in the catalog: ' + item.rule)
    const at = { rule: rule.code, requirement: item.id }
    const notes: MaintenanceFinding[] = []
    if (rule.source.revision !== item.revision)
      notes.push(finding('stale-requirement', 'O requisito cita outra revisão da regra', at))
    if (!rule.cases.some((entry) => entry.id === item.case))
      notes.push(finding('case-outside-rule', 'O caso do requisito não está ligado à regra', at))
    return notes
  })
}

async function loadAllEvidence(root: string, request: MaintenanceRequest) {
  const runs = new Map<string, EvidenceRun>()
  for (const source of request.evidence)
    runs.set(source.id, await loadEvidence(root, source, request.under))
  const scopes = new Set<string>()
  for (const run of runs.values()) {
    // History can span test revisions, never organizations, products or runner projects.
    const identity = scopeKey({ ...run.batch.scope, testRevision: '' })
    scopes.add(JSON.stringify([identity, run.nativeProject]))
  }
  check(scopes.size <= 1, 'Evidence runs must share scope and nativeProject')
  return runs
}

type Read = (path: string) => Promise<unknown>

async function loadBaseline(
  { baseline: declared }: MaintenanceRequest,
  evidence: ReadonlyMap<string, EvidenceRun>,
  read: Read,
): Promise<MaintenanceContext['baseline']> {
  const run = declared && evidence.get(declared.evidence)
  if (!declared || !run) return undefined
  return {
    evidence: run,
    requirements: parseRequirements(await read(declared.requirements)),
    rules: declared.rules ? parseCatalog(await read(declared.rules)).rules : undefined,
  }
}

/** Read every declared file once. Nothing is executed, fetched or written. */
export async function loadMaintenance(root: string, path: string): Promise<MaintenanceContext> {
  const read: Read = (file) => readMapJson(root, file, exactJson)
  const request = parseRequest(await read(path))
  const inventory = inventoryCases(root, {
    path: request.project,
    ...(request.profile && { profile: request.profile }),
    ...(request.specRoot && { specRoot: request.specRoot }),
  })
  const { project } = inventory.selection
  const manifest = parseCatalog(await readMapJson(project, request.rules, exactJson))
  const { rules, findings } = resolveRules(manifest, inventory)
  const requirements = parseRequirements(
    await readMapJson(project, request.requirements, exactJson),
  )
  const evidence = await loadAllEvidence(root, request)
  return {
    root,
    request,
    inventory,
    catalog: { title: manifest.title, domains: manifest.domains, rules },
    requirements,
    operations: request.operations ? parseOperations(await read(request.operations)) : [],
    evidence,
    current: request.current ? evidence.get(request.current) : undefined,
    baseline: await loadBaseline(request, evidence, read),
    approvals: request.approvals ? parseApprovals(await read(request.approvals)) : [],
    ...(request.coverage && { coverage: await loadCoverage(root, request.coverage) }),
    findings: [...findings, ...linkFindings(requirements, rules)],
  }
}
