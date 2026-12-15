import {
  imageFor,
  OUT_MOUNT,
  type PlanInput,
  SOURCE_MOUNT,
  standardMounts,
  type ToolPlan,
} from './types.js'

/** Semgrep with community security rulesets. Needs internet to fetch the rules. */
export function semgrepPlan(input: PlanInput): ToolPlan {
  return {
    tool: 'semgrep',
    image: imageFor('semgrep'),
    args: [
      'semgrep',
      'scan',
      '--config',
      'p/owasp-top-ten',
      '--config',
      'p/security-audit',
      '--config',
      'p/secrets',
      '--metrics=off',
      '--quiet',
      '--timeout',
      '20',
      '--max-target-bytes',
      '1000000',
      '--json',
      '--output',
      OUT_MOUNT + '/semgrep.json',
      SOURCE_MOUNT,
    ],
    mounts: standardMounts(input),
    output: 'semgrep.json',
    timeoutS: input.minutes * 60,
    env: { SEMGREP_SEND_METRICS: 'off' },
  }
}

/** Gitleaks without Git history. Secrets are redacted by the tool itself. No network needed. */
export function gitleaksPlan(input: PlanInput): ToolPlan {
  return {
    tool: 'gitleaks',
    image: imageFor('gitleaks'),
    args: [
      'detect',
      '--no-git',
      '--source',
      SOURCE_MOUNT,
      '--redact',
      '--report-format',
      'json',
      '--report-path',
      OUT_MOUNT + '/gitleaks.json',
      '--exit-code',
      '0',
      '--no-banner',
    ],
    mounts: standardMounts(input),
    network: 'none',
    output: 'gitleaks.json',
    timeoutS: input.minutes * 60,
  }
}

/** Trivy filesystem scan for vulnerable dependencies, secrets and misconfiguration. */
export function trivyPlan(input: PlanInput): ToolPlan {
  return {
    tool: 'trivy',
    image: imageFor('trivy'),
    args: [
      'fs',
      '--scanners',
      'vuln,secret,misconfig',
      '--format',
      'json',
      '--output',
      OUT_MOUNT + '/trivy.json',
      '--exit-code',
      '0',
      '--quiet',
      '--skip-dirs',
      '/src/node_modules',
      SOURCE_MOUNT,
    ],
    mounts: standardMounts(input),
    output: 'trivy.json',
    timeoutS: input.minutes * 60,
    cacheVolume: { name: 'qa-sec-trivy-cache', target: '/root/.cache' },
  }
}
