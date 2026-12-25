import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { EXCLUDED_SOURCE_DIRECTORIES, normalizedScope } from '../adoption-layout.js'
import { type Profile, profileOf } from '../project/input.js'
import { projectDirectory, safeEntry } from '../toolkit/files.js'
import { PROJECT } from '../toolkit/release.js'
import type { Finding, Selection, Source } from './model.js'
import { finding } from './model.js'

const MAX_SOURCE_BYTES = 1024 * 1024

function explicitDirectory(cwd: string, path: string) {
  const declared = resolve(cwd, path)
  const project = realpathSync(declared)
  check(
    !declared.startsWith('\\\\') &&
      !relative(declared, project) &&
      lstatSync(project).isDirectory(),
    'Select the automation directory directly without links',
  )
  return project
}

function selectedProfile(declared: Profile | undefined, input: string | undefined) {
  const requested = input === undefined ? undefined : profileOf(input)
  const profile = declared ?? requested
  check(profile, 'An existing project requires --profile playwright|cypress|api')
  check(
    !declared || !requested || declared === requested,
    'The profile differs from the automation project marker',
  )
  return profile
}

/** Use the scaffold's verified profile, or an explicit profile for an existing suite. */
export function selectProject(
  cwd: string,
  options: { path: string; profile?: string; specRoot?: string; caseTags?: boolean },
): Selection {
  const project = explicitDirectory(cwd, options.path)
  const marker = safeEntry(project, PROJECT)
  const declared = marker ? projectDirectory(cwd, options.path) : undefined
  const profile = selectedProfile(declared?.profile, options.profile)
  const { adoption } = declared ?? {}
  const configuredRoot = options.specRoot ?? adoption?.specRoot
  const fallback = !declared && profile === 'cypress' ? 'cypress/e2e' : 'tests'
  return {
    project,
    profile,
    specRoot: normalizedScope(configuredRoot ?? fallback),
    generated: !!declared && !adoption,
    explicitSpecRoot: configuredRoot !== undefined,
    ...(options.caseTags && { caseTags: true }),
  }
}

/** Read a bounded regular file without resolving a user-selected link. */
export function readText(project: string, file: string) {
  const stat = safeEntry(project, file)
  if (!stat) return undefined
  check(stat.isFile() && stat.size <= MAX_SOURCE_BYTES, 'Expected a text file up to 1 MiB: ' + file)
  return readFileSync(join(project, file), 'utf8')
}

function isSpec(selection: Selection, file: string) {
  return selection.profile === 'cypress'
    ? /\.cy\.[cm]?[jt]sx?$/i.test(file)
    : /\.(?:spec|test)\.[cm]?[jt]sx?$/i.test(file)
}

function inspectName(selection: Selection, file: string, notes: Finding[], files: string[]) {
  if (isSpec(selection, file)) files.push(file)
  else if (/\.(?:spec|test|cy)\.[cm]?[jt]sx?(?:\..+|~)?$/i.test(file))
    notes.push(
      finding(
        {
          rule: 'QA-01',
          code: 'undiscoverable-spec',
          severity: 'blocker',
          message:
            'This spec-like file does not match the selected runner. Confirm its profile and remove backup suffixes.',
        },
        { file },
      ),
    )
}

function inventory(selection: Selection, notes: Finding[]) {
  const { project, specRoot } = selection
  const root = safeEntry(project, specRoot)
  if (!root) {
    if (selection.explicitSpecRoot)
      notes.push(
        finding(
          {
            rule: 'QA-01',
            code: 'missing-spec-root',
            severity: 'blocker',
            message: 'The explicitly selected spec directory does not exist',
          },
          { file: specRoot },
        ),
      )
    return []
  }
  check(root.isDirectory(), 'Expected a spec directory: ' + specRoot)
  const queue = [specRoot]
  const files: string[] = []
  for (const directory of queue) {
    const entries = readdirSync(join(project, directory), { withFileTypes: true }).filter(
      (entry) => !EXCLUDED_SOURCE_DIRECTORIES.has(entry.name.toLowerCase()),
    )
    for (const entry of entries) {
      const file = directory + '/' + entry.name
      if (entry.isDirectory()) queue.push(file)
      else if (entry.isFile()) inspectName(selection, file, notes, files)
      else if (entry.isSymbolicLink()) {
        notes.push(
          finding(
            {
              rule: 'QA-19',
              code: 'linked-entry',
              severity: 'blocker',
              message: 'Linked entry makes the inventory incomplete',
            },
            { file },
          ),
        )
      }
    }
  }
  return files.sort()
}

/** Inventory supported specs, preserving an explicit finding for each unreadable candidate. */
export function inspectSources(selection: Selection, notes: Finding[]): Source[] {
  const sources: Source[] = []
  for (const file of inventory(selection, notes)) {
    try {
      const text = readText(selection.project, file)
      check(text !== undefined, 'Spec disappeared during inventory')
      sources.push({ file, text })
    } catch (error) {
      notes.push(
        finding(
          {
            rule: 'QA-19',
            code: 'unreadable-spec',
            severity: 'blocker',
            message: 'Unable to read the inventoried spec',
          },
          {
            file,
          },
        ),
      )
      if (!(error instanceof Error)) throw error
    }
  }
  return sources
}
