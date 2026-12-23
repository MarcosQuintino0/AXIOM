import { type Dirent, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { safeEntry } from '../toolkit/files.js'
import { type Finding, finding, type Selection } from './model.js'

// Document type, a single reviewer role letter and a version number, such as `analise-a-v1.md`.
const WORKING_DOCUMENT =
  /^(?:analise|revisao|parecer|critica|plano|relatorio|handoff|review|analysis)-[a-d]-v\d+\.md$/
// Guides that configure AI tools, and folders that hold prompts, opinions or rehearsal data.
const AGENT_GUIDE = /^(?:claude|agents|gemini)\.md$|^\.(?:cursorrules|windsurfrules)$/
const AGENT_FOLDERS = [
  '.claude',
  '.cursor',
  'prompts',
  'pareceres',
  'ensaios',
  'docs/prompts',
  'docs/pareceres',
  'docs/ensaios',
]
const MAX_DEPTH = 8
const MAX_ENTRIES = 5000

function isWorkingDocument(entry: Dirent) {
  const name = entry.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return entry.isFile() && WORKING_DOCUMENT.test(name)
}

function directory(project: string, path: string) {
  try {
    return safeEntry(project, path)?.isDirectory() ? 'present' : 'absent'
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return 'unreadable'
  }
}

/** Walk `docs/` without following links, within fixed depth and entry limits. */
function scanDocuments(project: string) {
  const files: string[] = []
  let complete = true
  const queue = [{ path: 'docs', depth: 1 }]
  let visited = 0
  for (const { path, depth } of queue) {
    for (const entry of readdirSync(join(project, path), { withFileTypes: true })) {
      if (++visited > MAX_ENTRIES) return { files, complete: false }
      const child = path + '/' + entry.name
      if (isWorkingDocument(entry)) files.push(child)
      else if (entry.isDirectory() && depth < MAX_DEPTH)
        queue.push({ path: child, depth: depth + 1 })
      else if (!entry.isFile()) complete = false
    }
  }
  return { files, complete }
}

function documents(project: string) {
  const state = directory(project, 'docs')
  return state === 'present' ? scanDocuments(project) : { files: [], complete: state === 'absent' }
}

function agentArtifacts(project: string) {
  const guides = readdirSync(project, { withFileTypes: true })
    .filter((entry) => entry.isFile() && AGENT_GUIDE.test(entry.name.toLowerCase()))
    .map(({ name }) => name)
  const folders = AGENT_FOLDERS.filter((path) => directory(project, path) === 'present')
  return [...guides, ...folders]
}

/**
 * Flag unmistakable agent working documents at the project root and under `docs/`. They block only
 * generated suites with the `src/suporte` layout; other suites receive a review.
 */
export function checkResidue({ project, generated }: Selection, notes: Finding[]) {
  const current = generated && directory(project, 'src/suporte') === 'present'
  const root = readdirSync(project, { withFileTypes: true })
    .filter(isWorkingDocument)
    .map(({ name }) => name)
  const nested = documents(project)
  for (const file of [...root, ...nested.files, ...agentArtifacts(project)].sort()) {
    notes.push(
      finding(
        {
          rule: 'QA-19',
          code: 'agent-working-document',
          severity: current ? 'blocker' : 'review',
          message:
            'Move this agent working document to the QA area outside the suite without copying its content into the suite',
        },
        { file },
      ),
    )
  }
  if (!nested.complete) {
    notes.push(
      finding(
        {
          rule: 'QA-19',
          code: 'document-scan-incomplete',
          severity: 'review',
          message: 'Verify by hand that linked or deeply nested documentation has no working files',
        },
        { file: 'docs' },
      ),
    )
  }
}
