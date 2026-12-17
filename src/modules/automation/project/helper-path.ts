import type { Profile } from './input.js'

/** Return the generated project's source directory for helpers of the selected profile. */
export function helperRoot(profile: Profile) {
  return 'src/' + (profile === 'api' ? 'clients' : 'components')
}

export const API_RESPONSE_FIELD_PATH = helperRoot('api') + '/response-field.ts'

/** Place the case helper under the validated domain and behavior inside the profile's helper root. */
export function caseHelperPath(profile: Profile, location: { domain: string; behavior: string }) {
  return helperRoot(profile) + '/' + location.domain + '/' + location.behavior + '.ts'
}

/** Resolve a project-relative helper path from a spec under tests/<domain>. */
export function specHelperImport(path: string) {
  return '../../' + path
}
