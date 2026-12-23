import { requireThat as check } from '../../../core/shared/assertions.js'
import { safeEntry } from '../toolkit/files.js'
import type { Profile } from './input.js'

/** Directories that hold a suite's helpers. The project on disk decides which one applies. */
export interface SuiteLayout {
  helpers: string
  support: string
  responseField: string
  /** Holds the comparison capture files and the project identity. */
  capture: string
  portuguese: boolean
}

function layout(helpers: string, support: string, responseField: string, portuguese = false) {
  return { helpers, support, responseField, capture: support, portuguese } satisfies SuiteLayout
}

export const WEB = layout('src/components', 'src/support', '')
export const LEGACY_API = layout('src/clients', 'src/support', 'src/clients/response-field.ts')
export const PORTUGUESE_API = layout(
  'src/clientes',
  'src/suporte',
  'src/suporte/campo-da-resposta.ts',
  true,
)
/** The opt-in layout keeps the Portuguese folders and moves capture out of the authoring support. */
export const V3_API: SuiteLayout = { ...PORTUGUESE_API, capture: 'tools/infra' }

/** Select the layout of a project that is about to be created. */
export function newLayout(profile: Profile): SuiteLayout {
  return profile === 'api' ? PORTUGUESE_API : WEB
}

/**
 * Keep generating into the layout an existing suite already uses, identified by where its
 * comparison writer is. A V3 writer together with another one is ambiguous and fails closed.
 * Without V3, the Portuguese writer keeps precedence over the legacy folders.
 */
export function projectLayout(project: string, profile: Profile): SuiteLayout {
  if (profile !== 'api') return WEB
  const installed = ({ capture }: SuiteLayout) =>
    !!safeEntry(project, capture + '/comparison-writer.ts')
  if (!installed(V3_API)) return installed(PORTUGUESE_API) ? PORTUGUESE_API : LEGACY_API
  check(
    !installed(PORTUGUESE_API) && !installed(LEGACY_API),
    'Found comparison-writer.ts in tools/infra and in src. Keep only one capture folder.',
  )
  return V3_API
}

/** Place the case helper under the validated domain and behavior inside the helper root. */
export function caseHelperPath(
  { helpers }: SuiteLayout,
  location: { domain: string; behavior: string },
) {
  return helpers + '/' + location.domain + '/' + location.behavior + '.ts'
}

/** Resolve a project-relative helper path from a spec under tests/<domain>. */
export function specHelperImport(path: string) {
  return '../../' + path
}
