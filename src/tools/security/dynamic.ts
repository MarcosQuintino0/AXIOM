import { imageFor, OUT_MOUNT, outputName, type PlanInput, type ToolPlan } from './types.js'

function dynamicBase(
  input: PlanInput,
  tool: string,
  image: string,
): Omit<ToolPlan, 'args' | 'output'> {
  return {
    tool,
    image: imageFor(image),
    mounts: [{ host: input.outDir, container: OUT_MOUNT, readonly: false }],
    network: input.network,
    timeoutS: input.minutes * 60,
    hostGateway: input.hostGateway,
  }
}

/** Global exclude rules so the spider and scanner skip excluded paths. */
function zapExclusions(input: PlanInput): string[] {
  const options = (input.excludes ?? []).map(
    (regex, index) =>
      `-config globalexcludeurl.url_list.url(${index}).regex=${regex} -config globalexcludeurl.url_list.url(${index}).enabled=true`,
  )
  return options.length ? ['-z', options.join(' ')] : []
}

/** ZAP baseline: spider plus passive rules only. Never attacks. */
export function zapBaselinePlan(input: PlanInput): ToolPlan {
  const [target = ''] = input.targets
  return {
    ...dynamicBase(input, 'zap-baseline', 'zap'),
    args: [
      'zap-baseline.py',
      '-t',
      target,
      '-J',
      outputName('zap-baseline', 'json', input),
      '-I',
      '-m',
      String(Math.max(1, Math.min(5, Math.floor(input.minutes / 3)))),
      ...zapExclusions(input),
    ],
    mounts: [{ host: input.outDir, container: '/zap/wrk', readonly: false }],
    output: outputName('zap-baseline', 'json', input),
  }
}

/** ZAP API scan from an OpenAPI file. It runs an active scan, so it needs the "ativo" intensity. */
export function zapApiPlan(input: PlanInput): ToolPlan {
  const [target = ''] = input.targets
  return {
    ...dynamicBase(input, 'zap-api', 'zap'),
    args: [
      'zap-api-scan.py',
      '-t',
      '/zap/wrk/' + (input.specFile ?? 'openapi.json'),
      '-f',
      'openapi',
      '-O',
      target,
      '-J',
      outputName('zap-api', 'json', input),
      '-I',
      ...zapExclusions(input),
    ],
    mounts: [{ host: input.outDir, container: '/zap/wrk', readonly: false }],
    output: outputName('zap-api', 'json', input),
  }
}

const SAFE_EXCLUDED_TAGS =
  'dos,intrusive,bruteforce,fuzz,rce,sqli,xss,oast,destructive,wordpress-plugin'
const ACTIVE_EXCLUDED_TAGS = 'dos,destructive,bruteforce,oast'

/** Nuclei without denial-of-service, brute force or intrusive templates, rate limited. */
export function nucleiPlan(input: PlanInput): ToolPlan {
  const args = [
    '-jsonl',
    '-o',
    OUT_MOUNT + '/nuclei.jsonl',
    '-silent',
    '-ni',
    '-timeout',
    '6',
    '-retries',
    '1',
  ]
  args.push('-rate-limit', String(Math.max(1, Math.floor(input.rate))), '-c', '5', '-bs', '5')
  args.push(
    '-exclude-tags',
    input.intensity === 'ativo' ? ACTIVE_EXCLUDED_TAGS : SAFE_EXCLUDED_TAGS,
  )
  args.push(
    '-tags',
    input.intensity === 'ativo' ? 'exposure,misconfig,panel,cve,takeover' : 'exposure,misconfig',
  )
  args.push('-ud', '/templates', '-severity', 'low,medium,high,critical')
  for (const target of input.targets) args.push('-u', target)
  return {
    ...dynamicBase(input, 'nuclei', 'nuclei'),
    args,
    output: 'nuclei.jsonl',
    cacheVolume: { name: 'qa-sec-nuclei-templates', target: '/templates' },
  }
}

/** Nmap service detection on the exact in-scope ports only. */
export function nmapPlan(input: PlanInput): ToolPlan {
  const endpoints = input.targets.map((target) => new URL(target))
  const [first] = endpoints
  const ports = [
    ...new Set(endpoints.map((url) => url.port || (url.protocol === 'https:' ? '443' : '80'))),
  ]
  return {
    ...dynamicBase(input, 'nmap', 'nmap'),
    args: [
      '-sT',
      '-sV',
      '--version-light',
      '-Pn',
      '-T3',
      '--max-rate',
      String(Math.max(1, Math.floor(input.rate))),
      '--open',
      '-p',
      ports.join(','),
      '-oX',
      OUT_MOUNT + '/' + outputName('nmap', 'xml', input),
      '--',
      (first?.hostname ?? '').replace(/^\[|\]$/g, ''),
    ],
    output: outputName('nmap', 'xml', input),
  }
}
