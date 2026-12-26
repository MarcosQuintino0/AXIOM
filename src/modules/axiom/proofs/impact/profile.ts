/*
 * The explicit authorization of the operator. It names every repository, commit and file that may
 * be read. Nothing from a ticket, a page or an agent ever adds a path.
 */
import { dirname, isAbsolute } from 'node:path'

import { boundedText, redact, safeRelative } from '../../../../context/safety.js'
import { fieldsOf, InvalidAnswer, listOf, textOf, wordOf } from '../../missions/agent-reader.js'
import { sha256 } from '../../missions/store.js'

const PROFILE_BYTES = 64 * 1024
/** The analysis reads at most this number of sources, so a longer list is refused here. */
const MAX_SOURCES = 80

export interface VersionSources {
  version: string
  repositories: { name: string; path: string; base: string; head: string }[]
  documents: string[]
  sources: string[]
}
export interface ImpactProfile {
  /** Folder of the profile. Every path is relative to it. */
  folder: string
  digest: string
  title: string
  authorization: string
  versions: VersionSources[]
}

function labelOf(value: unknown, path: string): string {
  const label = textOf(value, path, 200)
  if (redact(label) !== label) throw new InvalidAnswer(`${path} tem um dado protegido.`)
  return label
}

function pathOf(value: unknown, path: string): string {
  const relative = safeRelative(value)
  if (!relative) throw new InvalidAnswer(`${path} precisa ser um caminho dentro da pasta.`)
  return relative
}

/** A branch may move, so only a full commit hash identifies a version. */
function commitOf(value: unknown, path: string): string {
  const commit = textOf(value, path, 64)
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    throw new InvalidAnswer(`${path} precisa ser o hash completo de um commit.`)
  return commit
}

function repositoryOf(value: unknown, path: string): VersionSources['repositories'][number] {
  const fields = fieldsOf(value, path, ['name', 'path', 'base', 'head'])
  return {
    name: labelOf(fields.name, `${path}.name`),
    path: fields.path === '.' ? '.' : pathOf(fields.path, `${path}.path`),
    base: commitOf(fields.base, `${path}.base`),
    head: commitOf(fields.head, `${path}.head`),
  }
}

function versionOf(value: unknown, path: string): VersionSources {
  const fields = fieldsOf(value, path, ['version', 'repositories', 'documents', 'sources'])
  const documents = listOf(fields.documents, `${path}.documents`, [0, MAX_SOURCES], pathOf)
  const sources = listOf(fields.sources, `${path}.sources`, [0, MAX_SOURCES], pathOf)
  if (documents.length + sources.length > MAX_SOURCES)
    throw new InvalidAnswer(`${path} passa de ${MAX_SOURCES} fontes.`)
  return {
    version: labelOf(fields.version, `${path}.version`),
    repositories: listOf(fields.repositories, `${path}.repositories`, [1, 4], repositoryOf),
    documents,
    sources,
  }
}

/** Read the profile given by the operator. Anything outside of the contract refuses all of it. */
export async function loadImpactProfile(file: string): Promise<ImpactProfile> {
  if (!isAbsolute(file)) throw new InvalidAnswer('O perfil precisa de um caminho absoluto.')
  const body = await boundedText(file, PROFILE_BYTES)
  const open = ['schema', 'product', 'kind', 'title', 'authorization', 'versions']
  const fields = fieldsOf(JSON.parse(body), 'perfil', open)
  if (fields.schema !== 1) throw new InvalidAnswer('perfil.schema precisa ser 1.')
  // Only the demonstration may be read. A real product has its own authorized flow.
  wordOf(fields.product, 'perfil.product', ['mercado-demo'])
  wordOf(fields.kind, 'perfil.kind', ['synthetic-local'])
  const versions = listOf(fields.versions, 'perfil.versions', [1, 8], versionOf)
  if (new Set(versions.map((entry) => entry.version)).size !== versions.length)
    throw new InvalidAnswer('perfil.versions repete uma versão.')
  return {
    folder: dirname(file),
    digest: sha256(body),
    title: labelOf(fields.title, 'perfil.title'),
    authorization: labelOf(fields.authorization, 'perfil.authorization'),
    versions,
  }
}
