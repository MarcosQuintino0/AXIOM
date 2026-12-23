import { safeEntry } from '../toolkit/files.js'
import type { Profile } from './input.js'

/** Directories that hold a suite's helpers. The project on disk decides which one applies. */
export interface SuiteLayout {
  helpers: string
  support: string
  responseField: string
  portuguese: boolean
}

function layout(helpers: string, support: string, responseField: string, portuguese = false) {
  return { helpers, support, responseField, portuguese } satisfies SuiteLayout
}

export const WEB = layout('src/components', 'src/support', '')
export const LEGACY_API = layout('src/clients', 'src/support', 'src/clients/response-field.ts')
export const PORTUGUESE_API = layout(
  'src/clientes',
  'src/suporte',
  'src/suporte/campo-da-resposta.ts',
  true,
)

/** Select the layout of a project that is about to be created. */
export function newLayout(profile: Profile): SuiteLayout {
  return profile === 'api' ? PORTUGUESE_API : WEB
}

/** Keep generating into the layout an existing suite already uses. */
export function projectLayout(project: string, profile: Profile): SuiteLayout {
  if (profile !== 'api') return WEB
  return safeEntry(project, PORTUGUESE_API.support + '/comparison-writer.ts')
    ? PORTUGUESE_API
    : LEGACY_API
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
