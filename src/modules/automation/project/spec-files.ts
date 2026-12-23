import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { caseHelperPath, projectLayout } from './helper-path.js'
import type { Profile } from './input.js'
import { plainDirectory } from './workspace.js'

function checkCaseId(tests: string, id: string, extension: string) {
  const entries = readdirSync(tests, { recursive: true, withFileTypes: true })
  const marker = '[' + id + ']'
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(extension)) continue
    const content = readFileSync(join(entry.parentPath, entry.name), 'utf8')
    check(
      !content.toLowerCase().includes(marker.toLowerCase()),
      'Case ID already exists in tests: ' + id,
    )
  }
}

function addDomain(parent: string, domain: string) {
  const directory = join(parent, domain)
  if (!existsSync(directory)) mkdirSync(directory)
  plainDirectory(directory)
  return directory
}

function combinedSpecWriteFailure(writeError: unknown, rollbackError: unknown): AggregateError {
  const reason = writeError instanceof Error ? writeError.message : String(writeError)
  return new AggregateError([writeError, rollbackError], reason + ' (helper rollback failed)', {
    cause: writeError,
  })
}

function rollbackHelper(helper: string, writeError: unknown): never {
  try {
    unlinkSync(helper)
  } catch (rollbackError) {
    throw combinedSpecWriteFailure(writeError, rollbackError)
  }
  throw writeError
}

/** Write a new spec and its helper without following directory links or replacing existing files. */
export function writeSpec(
  project: string,
  profile: Profile,
  location: { domain: string; behavior: string; id: string },
  source: { spec: string; helper: string },
) {
  const tests = join(project, 'tests')
  const sourceRoot = join(project, 'src')
  const layout = projectLayout(project, profile)
  const helpers = join(project, layout.helpers)
  for (const directory of [tests, sourceRoot, helpers]) plainDirectory(directory)
  const extension = profile === 'cypress' ? '.cy.ts' : '.spec.ts'
  checkCaseId(tests, location.id, extension)
  const path = join(addDomain(tests, location.domain), location.behavior + extension)
  addDomain(helpers, location.domain)
  const helper = join(project, caseHelperPath(layout, location))
  check(!existsSync(path), 'Spec already exists: ' + path)
  writeFileSync(helper, source.helper, { flag: 'wx' })
  try {
    writeFileSync(path, source.spec, { flag: 'wx' })
  } catch (error) {
    rollbackHelper(helper, error)
  }
  return { path, helper }
}
