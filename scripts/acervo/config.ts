import { existsSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

import { identifier, object, parseScope, text } from '../../src/context/knowledge/validation.js'
import { safeRelative } from '../../src/context/safety.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { folderOmission, isAssessmentFolder } from './discovery.js'

const fields = [
  'organization',
  'product',
  'name',
  'version',
  'asOf',
  'component',
  'revision',
  'blind',
  'folders',
  'objective',
]

/** Reading the whole original requires the literal "all". An absent grant never means everything. */
function grantedFolders(value: unknown): string[] {
  if (value === 'all') return ['.']
  requireThat(
    Array.isArray(value) && value.length > 0 && value.length <= 20,
    'Informe em "folders" de 1 a 20 pastas permitidas ou "all" para a raiz inteira.',
  )
  const folders = Array.from(value, (entry: unknown) => {
    const folder = safeRelative(entry)
    requireThat(folder && folder === entry, 'Pasta permitida inválida, privada ou fora da raiz.')
    // Naming a folder must not open what the walk itself would refuse to enter.
    requireThat(
      !folder.split('/').some(folderOmission),
      'Pasta oculta, gerada ou de dependências ou avaliação não pode ser autorizada: ' + folder,
    )
    return folder
  })
  return [...new Set(folders)].sort()
}

/** Validate the identity and the grant before anything in the original is opened. */
export function parseConfig(input: unknown) {
  const raw = object(input, fields)
  const { organization, product, version, asOf, blind, component, revision } = raw
  // A missing property is still a configuration error. Only an explicit null requests a draft.
  const draft = version === null
  const scope = parseScope({
    organization,
    product,
    version: draft ? 'provisoria' : version,
    asOf,
    blind,
    sources: [],
  })
  requireThat(
    identifier(component) && identifier(revision),
    'Informe "component" e "revision" válidos.',
  )
  return {
    ...(draft ? { provisional: true } : {}),
    scope,
    component,
    revision,
    name: raw.name === undefined ? scope.product : text(raw.name, 160),
    objective: raw.objective === undefined ? '' : text(raw.objective, 500),
    folders: grantedFolders(raw.folders),
  }
}

export type PreparationConfig = ReturnType<typeof parseConfig>

function contains(parent: string, child: string) {
  const path = relative(parent, child)
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}

function insideCheckout(folder: string): boolean {
  if (existsSync(join(folder, '.git'))) return true
  const parent = dirname(folder)
  return parent !== folder && insideCheckout(parent)
}

async function realDirectory(folder: string) {
  const entry = await lstat(folder)
  requireThat(entry.isDirectory(), 'QA_ROOT e ORIGINAL_ROOT devem ser pastas reais, sem links.')
  return realpath(folder)
}

/** Return both canonical roots only when no QA output could land in the original or a checkout. */
export async function separateRoots(qaRoot: string, originalRoot: string) {
  const qa = await realDirectory(qaRoot)
  const original = await realDirectory(originalRoot)
  requireThat(!original.split(sep).some(isAssessmentFolder), 'Raiz em pasta de avaliação.')
  requireThat(
    !contains(original, qa) && !contains(qa, original),
    'QA_ROOT e ORIGINAL_ROOT devem ser pastas separadas, uma fora da outra.',
  )
  requireThat(!insideCheckout(qa), 'QA_ROOT deve ficar fora de qualquer repositório Git.')
  return { qa, original }
}
