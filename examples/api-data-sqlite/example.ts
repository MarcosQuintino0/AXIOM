import { lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { openDataJournal } from '../../src/modules/automation/api/data/index.js'
import { sqliteAdapter } from './adapter.js'
import { policy } from './config.js'
import { createFixtureSchema } from './database.js'
import { readDiagnostics } from './diagnostics.js'
import { captureBaseline, sqliteObserver } from './observer.js'

const prefix = 'qa-api-sqlite-'
const databaseName = 'fixture.sqlite'

function fixturePath(directory: string) {
  return join(directory, databaseName)
}

function exampleAccess(directory: string) {
  const databasePath = fixturePath(directory)
  return {
    directory,
    databasePath,
    policy,
    journal: openDataJournal(join(directory, 'journal')),
    adapter: sqliteAdapter(databasePath, directory),
    observer: sqliteObserver(databasePath, directory),
    diagnostics: (reservation: string) => readDiagnostics(directory, reservation),
  }
}

/** Allocate a new target SQLite file and separate supervisor state for each demonstration. */
export async function createSqliteExample() {
  const directory = await mkdtemp(join(await realpath(tmpdir()), prefix))
  const close = () => rm(directory, { recursive: true, force: true })
  try {
    await mkdir(join(directory, 'evidence'))
    const databasePath = fixturePath(directory)
    createFixtureSchema(databasePath)
    await captureBaseline(databasePath, directory)
    return { ...exampleAccess(directory), close }
  } catch (error) {
    await close()
    throw error
  }
}

/** Reopen only a preexisting temporary demonstration for the standalone observer. */
export async function reopenSqliteExample(directory: string) {
  const temporary = await realpath(tmpdir())
  const canonical = await realpath(directory)
  if (dirname(canonical) !== temporary || !basename(canonical).startsWith(prefix))
    throw new Error('SQLite observer requires a temporary example directory')
  const [database, evidence, journal] = await Promise.all(
    [databaseName, 'evidence', 'journal'].map((path) => lstat(join(canonical, path))),
  )
  if (!database?.isFile() || !evidence?.isDirectory() || !journal?.isDirectory())
    throw new Error('SQLite observer requires a complete local example')
  return exampleAccess(canonical)
}
