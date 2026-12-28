import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import type { KnowledgeScope } from '../../src/context/knowledge/types.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import type { Mission } from '../../src/core/types.js'

/** One authorized synthetic document of the session. */
export interface InvestigationDocument {
  id: string
  title: string
  text: string
}

export interface WorkspaceInput {
  folder: string
  ticket: string
  manual: string
  docs: readonly InvestigationDocument[]
  withKnowledge: boolean
}

/** Each sequence spends one run and its replay, with an API call and an assertion in each. */
export const maxSequences = 30
const budget = { maxRuns: maxSequences * 2, maxSteps: maxSequences * 4, maxMinutes: 120 }

const profileId = 'investigation'
const catalogFile = 'catalog.json'
const identity = { organization: 'laboratory', product: 'investigation-exercise', version: '1' }
const delivery = {
  ...identity,
  environment: 'lab',
  profile: 'api',
  components: { simulator: '1' },
}

/** Never replace a file, even one left by an interrupted attempt. */
function writeNew(file: string, content: string) {
  writeFileSync(file, content, { flag: 'wx', mode: 0o600 })
}

function writeJson(file: string, value: unknown) {
  writeNew(file, JSON.stringify(value, null, 2) + '\n')
}

function insideGit(folder: string) {
  let current = folder
  while (!existsSync(join(current, '.git'))) {
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
  return true
}

/** Take a new or empty folder whose real location is outside every Git checkout. */
function claimFolder(folder: string) {
  requireThat(isAbsolute(folder), 'Expected an absolute session folder')
  const requested = resolve(folder)
  const target = join(realpathSync(dirname(requested)), basename(requested))
  requireThat(!insideGit(target), 'The session folder must stay outside Git repositories')
  const entry = lstatSync(target, { throwIfNoEntry: false })
  if (!entry) mkdirSync(target, { mode: 0o700 })
  else
    requireThat(
      entry.isDirectory() && readdirSync(target).length === 0,
      'Expected a new or empty session folder',
    )
  return target
}

function missionFor(url: string, ticket: string): Mission {
  const title = ticket.trim().split(/\r?\n/, 1)[0] ?? ''
  return {
    url,
    mode: 'ticket',
    prompt: ticket,
    authorized: true,
    blind: false,
    environment: 'lab',
    project: identity.product,
    version: identity.version,
    mapDelivery: delivery,
    documents: ['manual.md'],
    ticket: { title: title.slice(0, 200), description: ticket },
    budget,
  }
}

/** Import the documents through the same preview and approval used for a real product. */
function storeDocuments(
  home: string,
  scope: KnowledgeScope,
  docs: readonly InvestigationDocument[],
) {
  mkdirSync(join(home, 'inputs'))
  const sources = docs.map(({ id, title, text }, index) => {
    const path = 'inputs/document-' + (index + 1) + '.md'
    writeNew(join(home, path), title.replace(/\s+/g, ' ').trim() + '\n\n' + text + '\n')
    return { id, component: 'documents', revision: '1', kind: 'document', path }
  })
  writeJson(join(home, catalogFile), {
    products: [{ ...identity, name: 'Investigation exercise', sources }],
  })
  const { token, issues } = preview(home, scope, catalogFile)
  const problems = issues.map(({ source, reason }) => source + ' (' + reason + ')').join(', ')
  requireThat(token, 'The documents could not be imported: ' + problems)
  applyPreview(home, scope, catalogFile, token)
}

function checkInput({ ticket, manual, docs, withKnowledge }: WorkspaceInput) {
  requireThat(ticket.trim() && manual.trim(), 'Expected a ticket and a manual')
  requireThat(!withKnowledge || docs.length > 0, 'Knowledge requires at least one document')
}

/**
 * Prepare an authorized mission, its private product home and a disposable registry. Without
 * knowledge the documents are not even written, so no later step can read them.
 */
export function prepareWorkspace(input: WorkspaceInput, url: string) {
  checkInput(input)
  const { ticket, manual, docs, withKnowledge } = input
  const folder = claimFolder(input.folder)
  const root = join(folder, 'workspace')
  const home = join(folder, 'products', profileId)
  const registry = join(folder, 'registry.json')
  const telemetry = join(folder, 'telemetry.jsonl')
  // Creating this folder fails if another session has claimed the same location.
  mkdirSync(root)
  mkdirSync(join(root, 'plans'))
  mkdirSync(home, { recursive: true })
  writeNew(telemetry, '')
  writeNew(join(root, 'manual.md'), manual)
  writeJson(join(root, 'mission.json'), missionFor(url, ticket))
  const scope: KnowledgeScope = {
    ...identity,
    asOf: new Date().toISOString().slice(0, 10),
    sources: withKnowledge ? docs.map(({ id }) => id) : [],
    blind: false,
  }
  writeJson(join(home, 'scope.json'), scope)
  if (withKnowledge) storeDocuments(home, scope, docs)
  writeJson(registry, {
    schema: 1,
    products: [{ id: profileId, workspace: root, access: 'record', delivery, integrations: [] }],
  })
  return {
    folder,
    root,
    registry,
    /** Keep the exact input of a command and return its location for the engine. */
    save(name: string, value: unknown) {
      const file = join(root, 'plans', name + '.json')
      writeJson(file, value)
      return file
    },
    /** Append measurements only. Tickets, documents, steps and results never enter this file. */
    record(event: string, details: Record<string, string | number | boolean | null>) {
      const line = JSON.stringify({ at: new Date().toISOString(), event, ...details })
      appendFileSync(telemetry, line + '\n')
    },
  }
}

export type InvestigationWorkspace = ReturnType<typeof prepareWorkspace>
