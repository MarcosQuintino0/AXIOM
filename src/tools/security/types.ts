/** Pinned images. Override one with QA_SEC_IMAGE_<TOOL> (for example QA_SEC_IMAGE_SEMGREP). */
const defaultImages: Readonly<Record<string, string>> = {
  semgrep:
    'semgrep/semgrep@sha256:6b9720fe4840fd9469f9189ce61a8cfa5ff6200c786e7ef5a822c3ec58f880c8',
  gitleaks:
    'zricethezav/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f',
  trivy: 'aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36',
  zap: 'zaproxy/zap-stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c',
  nuclei:
    'projectdiscovery/nuclei@sha256:582d5546902e67052097cb2d07296c642d50a1afc5e44623cb038845df9a32eb',
  nmap: 'instrumentisto/nmap@sha256:96f6ed194519b62421a1a1c57809e65a7f94d2aa1c8c25676f247e5e148c0827',
}

export interface Mount {
  host: string
  container: string
  readonly: boolean
}

/** Everything needed to run one tool in one container, with no side effect until it is executed. */
export interface ToolPlan {
  tool: string
  image: string
  args: string[]
  mounts: Mount[]
  /** Docker network. "none" for tools that need no traffic, undefined for the default bridge. */
  network?: string | undefined
  /** Result file written inside the output folder. */
  output: string
  timeoutS: number
  env?: Record<string, string>
  /** Named volume kept between runs for rule or database caches. */
  cacheVolume?: { name: string; target: string }
  /** Set when the container must reach a service published on the host. */
  hostGateway?: boolean
  /** Memory limit of the container; 2g when absent. */
  memory?: string
  /** Command output to keep as the result when the tool prints instead of writing a file. */
  captureStdout?: boolean
}

export interface PlanInput {
  sourceDir?: string | undefined
  outDir: string
  /** Target URLs as the container sees them. Already checked against the mission scope. */
  targets: string[]
  rate: number
  minutes: number
  network?: string | undefined
  hostGateway: boolean
  intensity: 'passivo' | 'seguro' | 'ativo'
  specFile?: string | undefined
  /** Case-insensitive URL regexes the crawler must never request. */
  excludes?: string[] | undefined
  /** Distinguishes outputs when one tool runs once per target. */
  suffix?: string | undefined
}

/** Name an output file after the tool and the optional per-target suffix. */
export function outputName(base: string, extension: string, input: PlanInput): string {
  return base + (input.suffix ?? '') + '.' + extension
}

/** Resolve the image for a tool, honouring operator overrides. */
export function imageFor(tool: string): string {
  const override = process.env['QA_SEC_IMAGE_' + tool.toUpperCase().replaceAll('-', '_')]
  const image = override ?? defaultImages[tool]
  if (!image) throw new Error('Imagem desconhecida: ' + tool)
  return image
}

export const SOURCE_MOUNT = '/src'
export const OUT_MOUNT = '/out'

/** Mount the source tree read-only and the evidence folder read-write. */
export function standardMounts(input: PlanInput): Mount[] {
  const mounts: Mount[] = [{ host: input.outDir, container: OUT_MOUNT, readonly: false }]
  if (input.sourceDir)
    mounts.push({ host: input.sourceDir, container: SOURCE_MOUNT, readonly: true })
  return mounts
}
