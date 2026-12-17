import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { apiCaptureFiles, CAPTURE_MODEL } from '../api/capture/index.js'
import { dataSources } from './api-data.js'

export const PROJECT = '.qa-automation-project.json'
export const MANIFEST = 'tools/manifest.json'
export const CORE = 'tools/core'
export const STATE_DIR = 'tools/.qa-toolkit'
export const LINT = CORE + '/eslint.config.mjs'
export const REPORT = CORE + '/report.ts'
export const SCHEMA = CORE + '/report.schema.json'

export type Profile = 'playwright' | 'cypress' | 'api'
export type OfficialRelease = ReturnType<typeof officialRelease>

const INITIAL = '1.0.0'
const FIRST_API_DATA = '1.3.0'
export const API_RUNNER_CAPTURE_VERSION = '1.4.0'
export const API_UNIQUE_ATTEMPT_VERSION = '1.4.1'
const VERSIONS = [
  INITIAL,
  '1.1.0',
  '1.2.0',
  FIRST_API_DATA,
  API_RUNNER_CAPTURE_VERSION,
  API_UNIQUE_ATTEMPT_VERSION,
] as const
export type Version = (typeof VERSIONS)[number]

/** Identify profiles with an embedded and independently installable release. */
export function isProfile(value: unknown): value is Profile {
  return value === 'playwright' || value === 'cypress' || value === 'api'
}

/** Reject aliases and mutable version selectors. */
export function parseVersion(value: unknown): Version {
  const version = VERSIONS.find((candidate) => candidate === value)
  if (!version)
    throw new Error('Unknown toolkit version. Choose 1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0 or 1.4.1')
  return version
}

/** Identify releases that ship the API data lifecycle and capture. */
export function hasApiData(version: Version) {
  return (
    version === FIRST_API_DATA ||
    version === API_RUNNER_CAPTURE_VERSION ||
    version === API_UNIQUE_ATTEMPT_VERSION
  )
}

/** Identify releases that ship the report JSON schema. */
export function hasReportSchema(version: Version) {
  return version === '1.2.0' || hasApiData(version)
}

/** Encode durable toolkit artifacts with a single line ending. */
export function serialize(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n'
}

function lint(version: Version) {
  const additionalRule =
    version === INITIAL ? '' : "      'no-constant-binary-expression': 'error',\n"
  return [
    'export default [\n',
    '  {\n',
    '    linterOptions: { noInlineConfig: true },\n',
    '    rules: {\n',
    "      'no-debugger': 'error',\n",
    "      eqeqeq: ['error', 'always'],\n",
    additionalRule,
    '    },\n',
    '  },\n',
    ']\n',
  ].join('')
}

function report(profile: Profile, version: Version) {
  return [
    'export interface AutomationAttempt {\n',
    '  id: string\n',
    '  attempt: number\n',
    "  status: 'passed' | 'failed' | 'skipped'\n",
    '}\n\n',
    'export interface AutomationReportOptions {\n',
    '  label: string\n',
    '  customizeLabel?: (label: string, profile: string) => string\n',
    '}\n\n',
    'export function automationReport(attempts: readonly AutomationAttempt[], options?: AutomationReportOptions) {\n',
    "  const profile = '" + profile + "'\n",
    '  const label = options?.customizeLabel ? options.customizeLabel(options.label, profile) : options?.label\n',
    '  return {\n',
    '    schema: 1,\n',
    '    profile,\n',
    '    ...(label !== undefined && { label }),\n',
    "    toolkitVersion: '" + version + "',\n",
    '    attempts: attempts.map((attempt) => ({ ...attempt })),\n',
    '  }\n',
    '}\n',
  ].join('')
}

function reportSchema(profile: Profile, version: Version) {
  return serialize({
    type: 'object',
    required: ['schema', 'profile', 'toolkitVersion', 'attempts'],
    properties: {
      schema: { const: 1 },
      profile: { const: profile },
      toolkitVersion: { const: version },
      label: { type: 'string' },
      attempts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'attempt', 'status'],
          properties: {
            id: { type: 'string' },
            attempt: { type: 'integer', minimum: 1 },
            status: { enum: ['passed', 'failed', 'skipped'] },
          },
        },
      },
    },
  })
}

function apiSources(version: Version) {
  const capture = apiCaptureFiles()
  if (version === FIRST_API_DATA) {
    const source = capture[CAPTURE_MODEL]
    const current =
      "export const phases = ['preparation', 'transport', 'readback', 'runner', 'cleanup'] as const"
    const original =
      "export const phases = ['preparation', 'transport', 'readback', 'cleanup'] as const"
    if (!source?.includes(current))
      throw new Error('Cannot reconstruct the API toolkit 1.3.0 capture model')
    // Restore the sole changed line of the 1.3.0 asset. The release contract pins its original bytes.
    capture[CAPTURE_MODEL] = source.replace(current, original)
  }
  return { ...dataSources(version !== API_UNIQUE_ATTEMPT_VERSION), ...capture }
}

/** Reconstruct the original bytes and manifest without trusting an installed copy. */
export function officialRelease(profile: Profile, version: Version) {
  if (hasApiData(version) && profile !== 'api')
    throw new Error('Toolkit ' + version + ' requires the API profile')
  const files: Readonly<Record<string, string>> = {
    'tools/core/package.json': serialize({ private: true, type: 'module' }),
    [LINT]: lint(version),
    [REPORT]: report(profile, version),
    ...(hasApiData(version) && apiSources(version)),
    ...(hasReportSchema(version) && { [SCHEMA]: reportSchema(profile, version) }),
  }
  return {
    files,
    manifest: {
      schema: 1,
      contract: 1,
      profile,
      version,
      revision: digest(serialize(files)),
      files: Object.fromEntries(
        Object.entries(files).map(([path, bytes]) => [path, digest(bytes)]),
      ),
    },
  }
}

/** Identify the claimed release, whose full manifest is verified by the caller. */
export function claimedRelease(value: unknown, profile: Profile) {
  if (!isRecord(value) || value.profile !== profile) throw new Error('Toolkit profile mismatch')
  return officialRelease(profile, parseVersion(value.version))
}

/** Build the first release for a new project using paths relative to the project. */
export function initialTools(profile: Profile, withData = false): Record<string, string> {
  const { manifest, files } = officialRelease(
    profile,
    withData ? API_UNIQUE_ATTEMPT_VERSION : INITIAL,
  )
  return { ...files, [MANIFEST]: serialize(manifest) }
}
