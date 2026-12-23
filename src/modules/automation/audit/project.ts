import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { strictJson } from '../json.js'
import { controlPolicy } from '../project/workspace.js'
import { at, calls, type Syntax } from '../standards/ast.js'
import { checkStandards } from '../standards/check.js'
import { inspectSources, selectProject } from '../standards/files.js'
import { specParser } from '../standards/fixtures.js'
import type { Finding, Selection } from '../standards/model.js'
import { checkDeclaration } from '../standards/names.js'
import { runnerControl } from '../standards/runner.js'
import { safeEntry } from '../toolkit/files.js'
import { PROJECT } from '../toolkit/release.js'
import { inputBytes, matchingBytes } from './files.js'
import { blocker, type FileReference, type Plan, record } from './model.js'
import { checkRuleSources, headerReferences } from './sources.js'

function readProject(root: string, path: string, plan: Plan, notes: Finding[]) {
  const selection = selectProject(root, { path })
  const marker = record(
    strictJson(inputBytes(selection.project, PROJECT).toString('utf8')),
    selection.generated ? 'schema name product profile' : 'schema name product profile adoption',
    selection.generated ? ['controlToken', 'review', 'controlMode', 'controlDelivery'] : [],
  )
  controlPolicy(marker.controlToken, marker.review, {
    product: marker.product,
    controlDelivery: marker.controlDelivery,
    controlMode: marker.controlMode,
  })
  if (
    marker.name !== plan.project ||
    marker.product !== plan.product ||
    marker.profile !== plan.profile
  ) {
    blocker(
      notes,
      'QA-19',
      {
        code: 'project-identity-mismatch',
        message: 'The plan identifies a different automation project, product or profile',
      },
      { file: PROJECT },
    )
  }
  return selection
}

function verifyBytes(
  project: string,
  file: FileReference,
  { kind, auxiliary }: { kind: Bindings['kind']; auxiliary: boolean },
  notes: Finding[],
) {
  try {
    matchingBytes(project, file)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const rule = kind === 'spec' ? 'QA-19' : 'QA-25'
    blocker(
      notes,
      rule,
      { code: kind + '-hash-mismatch', message: 'Unable to verify the planned file SHA-256' },
      { file: file.path },
    )
    if (auxiliary) auxiliaryFailure(notes, file.path, 'auxiliary-hash-mismatch')
  }
}

function auxiliaryFailure(
  notes: Finding[],
  file: string,
  code: 'missing-auxiliary' | 'auxiliary-hash-mismatch',
) {
  const message =
    code === 'missing-auxiliary'
      ? 'An inventoried suite helper is absent from the plan'
      : 'The inventoried suite helper could not be bound to the planned revision'
  blocker(notes, 'QA-19', { code, message }, { file })
}

interface Bindings {
  declared: FileReference[]
  expected: Set<string>
  kind: 'spec' | 'config'
  auxiliary?: Set<string>
}

function byteBindings(
  project: string,
  { declared, expected, kind, auxiliary }: Bindings,
  notes: Finding[],
) {
  // Plan membership is an inventory issue. Verify configuration bytes separately in verifyBytes.
  const rule = 'QA-19'
  const seen = new Set<string>()
  for (const file of declared) {
    const location = { file: file.path }
    const key = file.path.toLowerCase()
    if (seen.has(key)) {
      blocker(
        notes,
        rule,
        { code: 'duplicate-' + kind, message: 'Duplicate file in the audit plan' },
        location,
      )
      continue
    }
    seen.add(key)
    if (!expected.delete(file.path) && kind === 'spec') {
      blocker(
        notes,
        rule,
        { code: 'extra-spec', message: 'Planned spec is absent from the suite inventory' },
        location,
      )
      continue
    }
    verifyBytes(project, file, { kind, auxiliary: auxiliary?.has(file.path) ?? false }, notes)
  }
  for (const file of expected) {
    blocker(
      notes,
      rule,
      { code: 'missing-' + kind, message: 'Current suite file is missing from the plan' },
      { file },
    )
    if (auxiliary?.has(file)) auxiliaryFailure(notes, file, 'missing-auxiliary')
  }
}

function* auxiliaryFiles(project: string, directories: string[]) {
  for (const directory of directories) {
    const entries = readdirSync(join(project, directory), { withFileTypes: true })
    for (const entry of entries) {
      const path = directory + '/' + entry.name
      if (entry.name === '.gitkeep' || path === 'tools/.qa-toolkit') continue
      check(!entry.isSymbolicLink(), 'Linked configuration directory or file')
      if (entry.isDirectory()) directories.push(path)
      else if (entry.isFile()) yield path
    }
  }
}

function generatedConfigs(selection: Selection) {
  const { project, profile } = selection
  const files = new Set([
    'package.json',
    'tsconfig.json',
    'eslint.config.mjs',
    profile === 'cypress' ? 'cypress.config.ts' : 'playwright.config.ts',
  ])
  if (safeEntry(project, 'package-lock.json')) files.add('package-lock.json')
  return files
}

const LEGACY_CONFIG =
  /^(?:[jt]sconfig(?:\.[\w-]+)*\.json|eslint\.config\.[cm]?[jt]s|\.eslintrc(?:\.[\w-]+)?|\.eslintignore|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/i

function adoptedConfigs({ project, profile }: Selection) {
  const runner =
    profile === 'cypress'
      ? /^cypress(?:\.config\.[cm]?[jt]s|\.json)$/i
      : /^playwright\.config\.[cm]?[jt]s$/i
  const files = new Set([PROJECT, 'package.json'])
  for (const name of readdirSync(project)) {
    if (runner.test(name) || LEGACY_CONFIG.test(name)) files.add(name)
  }
  return files
}

function supportFiles(selection: Selection, specs: Set<string>) {
  const files = selection.generated ? generatedConfigs(selection) : adoptedConfigs(selection)
  const directories = new Set(['src', 'tools', selection.specRoot])
  if (!selection.generated && selection.profile === 'cypress') {
    for (const path of ['cypress/fixtures', 'cypress/support', 'cypress/plugins'])
      directories.add(path)
  }
  const roots = [...directories].filter(
    (path) =>
      safeEntry(selection.project, path) &&
      ![...directories].some((other) => path.startsWith(other + '/')),
  )
  const auxiliary = new Set<string>()
  for (const path of auxiliaryFiles(selection.project, roots)) {
    if (!specs.has(path)) auxiliary.add(path)
  }
  return { expected: new Set([...files, ...auxiliary]), auxiliary }
}
interface Declaration {
  id: string
  spec: string
  staticSkip: boolean
}

function inspectCases(parsed: Syntax, selection: Selection, notes: Finding[]) {
  const file = parsed.source.fileName
  const headers = headerReferences(parsed.source)
  const cases: Declaration[] = []
  for (const call of calls(parsed.source)) {
    const control = runnerControl(call, parsed, selection.profile)
    if (!control) continue
    const { declared } = checkDeclaration(call, parsed, selection.profile, [])
    const cypressPending =
      selection.profile === 'cypress' && control.kind === 'case' && call.arguments.length === 1
    const excluded = control.excluded || cypressPending
    if (excluded && !declared) {
      blocker(
        notes,
        'QA-14',
        {
          code: 'unscoped-static-skip',
          message: 'The exclusion cannot be limited to one identified case',
        },
        at(parsed.source, call.getStart()),
      )
    }
    if (declared) {
      cases.push({ id: declared.id.toLowerCase(), spec: file, staticSkip: excluded })
    }
  }
  return { cases, headers }
}

function reconcileCases(declarations: Declaration[], plan: Plan, notes: Finding[]) {
  const actual = new Map(declarations.map((item) => [item.id, item.spec]))
  const seen = new Set<string>()
  for (const { id, spec } of plan.cases) {
    if (!seen.has(id) && !actual.has(id)) {
      blocker(
        notes,
        'QA-13',
        {
          code: 'undiscovered-planned-case',
          message: 'No static declaration identifies this planned case',
        },
        { file: spec },
      )
    }
    if (seen.has(id) || actual.get(id) !== spec) {
      blocker(
        notes,
        'QA-19',
        {
          code: 'extra-or-duplicate-case',
          message: 'Planned case does not uniquely identify its spec declaration',
        },
        { file: spec },
      )
    } else {
      actual.delete(id)
    }
    seen.add(id)
  }
  for (const spec of actual.values()) {
    blocker(
      notes,
      'QA-13',
      { code: 'missing-case', message: 'An identified case is absent from the plan' },
      {
        file: spec,
      },
    )
  }
  if (!plan.cases.some(({ required }) => required)) {
    blocker(
      notes,
      'QA-25',
      { code: 'empty-required-scope', message: 'The plan requires at least one case to execute' },
      { file: PROJECT },
    )
  }
}

function checkConfigs(selection: Selection, specs: Set<string>, plan: Plan, notes: Finding[]) {
  try {
    byteBindings(
      selection.project,
      { declared: plan.configs, ...supportFiles(selection, specs), kind: 'config' },
      notes,
    )
  } catch (error) {
    if (!(error instanceof Error)) throw error
    blocker(
      notes,
      'QA-25',
      {
        code: 'unreadable-config-inventory',
        message: 'Unable to inventory suite configuration and helpers',
      },
      { file: PROJECT },
    )
  }
}

/** Reconcile the declared revision with the suite, its static findings and rule sources. */
export function auditProject(root: string, path: string, plan: Plan, notes: Finding[]) {
  const selection = readProject(root, path, plan, notes)
  const standards = checkStandards(selection)
  notes.push(...standards.findings)
  const sources = inspectSources(selection, [])
  const specPaths = new Set(sources.map(({ file }) => file))
  checkConfigs(selection, specPaths, plan, notes)
  byteBindings(
    selection.project,
    { declared: plan.specs, expected: specPaths, kind: 'spec' },
    notes,
  )
  const parse = specParser(selection.project, selection.profile)
  const inspected = sources.map((source) => inspectCases(parse(source), selection, notes))
  const cases = inspected.flatMap((item) => item.cases)
  const headers = new Map(
    sources.map(({ file }, index) => [file, inspected[index]?.headers ?? new Set<string>()]),
  )
  reconcileCases(cases, plan, notes)
  checkRuleSources(selection.project, plan.cases, headers, notes)
  return {
    pendingReviews: standards.pendingReviews,
    staticSkips: new Set(cases.filter(({ staticSkip }) => staticSkip).map(({ id }) => id)),
  }
}
