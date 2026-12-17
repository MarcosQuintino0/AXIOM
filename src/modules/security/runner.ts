import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import type { SecurityMission, ToolExecution } from '../../contracts/security.js'
import { intensities } from '../../contracts/security.js'
import {
  dockerAvailable,
  imagePresent,
  networkDriver,
  networkMembers,
  runContainer,
} from '../../tools/security/docker.js'
import { nmapPlan, nucleiPlan, zapApiPlan, zapBaselinePlan } from '../../tools/security/dynamic.js'
import { gitleaksPlan, semgrepPlan, trivyPlan } from '../../tools/security/static.js'
import type { PlanInput, ToolPlan } from '../../tools/security/types.js'
import type { LoadedMission } from './mission.js'
import { writeJsonFile } from './mission.js'
import {
  assertInScope,
  assertToolAllowed,
  containerTarget,
  containerTargetProblems,
  exclusionPaths,
  exclusionPatterns,
  networkTools,
  ScopeError,
  toolIntensity,
} from './scope.js'

export const allTools = Object.keys(toolIntensity)
const DEFAULT_TOOLS = ['semgrep', 'gitleaks', 'trivy', 'nmap', 'zap-baseline']
const SPEC_NAMES = /^(?:openapi|swagger)[\w.-]*\.(?:json|ya?ml)$/i

export interface RunOptions {
  tools?: string[] | undefined
  pull?: boolean
  now?: Date
}

type Builder = (input: PlanInput) => ToolPlan
const BUILDERS: Readonly<Record<string, Builder>> = {
  semgrep: semgrepPlan,
  gitleaks: gitleaksPlan,
  trivy: trivyPlan,
  'zap-baseline': zapBaselinePlan,
  'zap-api': zapApiPlan,
  nuclei: nucleiPlan,
  nmap: nmapPlan,
}

function failed(tool: string, status: ToolExecution['status'], note: string): ToolExecution {
  return {
    ferramenta: tool,
    comando: '-',
    imagem: '-',
    duracao_s: 0,
    codigo_saida: null,
    status,
    nota: note,
  }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '.venv'])

function searchSpec(folder: string, depth: number): string | undefined {
  if (depth > 6) return undefined
  const entries = readdirSync(folder, { withFileTypes: true })
  const found = entries.find((entry) => entry.isFile() && SPEC_NAMES.test(entry.name))
  if (found) return join(folder, found.name)
  for (const entry of entries.filter((item) => item.isDirectory() && !SKIP_DIRS.has(item.name))) {
    const inner = searchSpec(join(folder, entry.name), depth + 1)
    if (inner) return inner
  }
  return undefined
}

/** First OpenAPI or Swagger file under the declared sources, as an absolute path. */
export function findSpec(sources: readonly string[], cwd: string): string | undefined {
  for (const source of sources) {
    const path = resolve(cwd, source)
    const spec = SPEC_NAMES.test(basename(path)) ? path : searchSpec(path, 0)
    if (spec) return spec
  }
  return undefined
}

function selectTools(
  requested: string[] | undefined,
  mission: SecurityMission,
  hasSource: boolean,
) {
  if (requested && requested.length === 0) throw new ScopeError(['--ferramentas está vazio'])
  const names = [...new Set(requested ?? DEFAULT_TOOLS)]
  const unknown = names.filter((name) => !(name in BUILDERS))
  if (unknown.length) throw new ScopeError(['ferramenta desconhecida: ' + unknown.join(', ')])
  return names.map((name) => {
    if (requested) assertToolAllowed(name, mission)
    return { name, skip: skipReason(name, mission, hasSource, requested === undefined) }
  })
}

function skipReason(
  name: string,
  mission: SecurityMission,
  hasSource: boolean,
  byDefault: boolean,
) {
  const needed = toolIntensity[name]
  if (byDefault && needed && intensities.indexOf(needed) > intensities.indexOf(mission.intensidade))
    return `exige intensidade ${needed}; a missão permite ${mission.intensidade}`
  if (!networkTools.has(name) && !hasSource) return 'a missão não declara fontes'
  return undefined
}

async function execute(plan: ToolPlan, outDir: string, pull: boolean): Promise<ToolExecution> {
  if (!imagePresent(plan.image) && !pull)
    return failed(
      plan.tool,
      'indisponivel',
      'imagem ausente: ' + plan.image + ' (use --baixar-imagens com autorização)',
    )
  const result = await runContainer(plan)
  const produced = existsSync(join(outDir, plan.output))
  return {
    ferramenta: plan.tool,
    comando: result.command,
    imagem: result.digest,
    duracao_s: Math.round(result.durationMs / 100) / 10,
    codigo_saida: result.exitCode,
    status: produced && !result.timedOut ? 'ok' : 'falhou',
    nota: result.timedOut
      ? 'tempo máximo excedido'
      : produced
        ? undefined
        : result.stderr.slice(-300),
  }
}

interface PlanSet {
  plans: ToolPlan[]
  notes: ToolExecution[]
}

type BaseInput = Omit<PlanInput, 'targets'>

function addSpecPlan(
  loaded: LoadedMission,
  build: Builder,
  base: BaseInput,
  first: string | undefined,
) {
  const spec = findSpec(loaded.sources, loaded.cwd)
  if (!spec || !first)
    return {
      notes: [failed('zap-api', 'pulada', 'nenhum arquivo OpenAPI encontrado nas fontes')],
      plans: [],
    }
  const copy = 'openapi' + spec.slice(spec.lastIndexOf('.'))
  copyFileSync(spec, join(base.outDir, copy))
  return { notes: [], plans: [build({ ...base, targets: [first], specFile: copy })] }
}

function nucleiPlans(
  loaded: LoadedMission,
  build: Builder,
  base: BaseInput,
  urls: string[],
): PlanSet {
  if (exclusionPaths(loaded.mission).length || loaded.mission.limite_req_s < 1)
    return {
      notes: [
        failed(
          'nuclei',
          'pulada',
          'o nuclei não filtra caminhos nem aceita menos de 1 req/s; as exclusões ou o limite da missão impedem a execução',
        ),
      ],
      plans: [],
    }
  return { notes: [], plans: [build({ ...base, targets: urls })] }
}

function plansForTool(
  name: string,
  loaded: LoadedMission,
  base: BaseInput,
  urls: string[],
): PlanSet {
  const build = BUILDERS[name]!
  if (!networkTools.has(name)) return { notes: [], plans: [build({ ...base, targets: [] })] }
  if (name === 'nuclei') return nucleiPlans(loaded, build, base, urls)
  if (name === 'zap-api') return addSpecPlan(loaded, build, base, urls[0])
  const plans = urls.map((url, index) =>
    build({ ...base, targets: [url], suffix: index ? '-' + (index + 1) : '' }),
  )
  return { notes: [], plans }
}

function plansFor(loaded: LoadedMission, names: string[], toolsDir: string): PlanSet {
  const { mission } = loaded
  const targets = mission.urls.map((_url, index) => containerTarget(mission, index))
  const base: BaseInput = {
    outDir: toolsDir,
    rate: mission.limite_req_s,
    minutes: mission.max_minutos_por_ferramenta,
    network: mission.rede_docker,
    intensity: mission.intensidade,
    excludes: exclusionPatterns(mission),
    hostGateway: targets.some((item) => item.gateway),
    sourceDir: loaded.sources.length === 1 ? loaded.sources[0] : undefined,
  }
  const parts = names.map((name) =>
    plansForTool(
      name,
      loaded,
      base,
      targets.map((item) => item.url),
    ),
  )
  return { plans: parts.flatMap((part) => part.plans), notes: parts.flatMap((part) => part.notes) }
}

/** A service name used as a container target must be a container really attached to the network. */
function assertServiceTargets(mission: SecurityMission, network: string): void {
  const members = networkMembers(network)
  const missing = mission.urls.flatMap((url, index) => {
    const host = new URL(containerTarget(mission, index).url).hostname
    const direct = host === new URL(url).hostname || host === 'host.docker.internal'
    return direct || members.includes(host) ? [] : [host]
  })
  if (missing.length)
    throw new ScopeError([
      `o serviço ${missing.join(', ')} não é um contêiner conectado à rede ${network}`,
    ])
}

function assertTargets(loaded: LoadedMission): void {
  const { mission } = loaded
  mission.urls.forEach((url, index) => {
    assertInScope(url, mission)
    const problems = containerTargetProblems(mission, index, containerTarget(mission, index).url)
    if (problems.length) throw new ScopeError(problems)
  })
  const network = mission.rede_docker
  if (network && ['host', 'null', undefined].includes(networkDriver(network)))
    throw new ScopeError(['rede_docker inexistente ou sem isolamento: ' + network])
  if (network) assertServiceTargets(mission, network)
}

async function runSelected(
  loaded: LoadedMission,
  options: RunOptions,
  toolsDir: string,
): Promise<ToolExecution[]> {
  const selected = selectTools(options.tools, loaded.mission, loaded.sources.length > 0)
  const skipped = selected
    .filter((item) => item.skip)
    .map((item) => failed(item.name, 'pulada', item.skip ?? ''))
  const active = selected.filter((item) => !item.skip).map((item) => item.name)
  if (!active.length) return skipped
  if (!dockerAvailable())
    return [
      ...skipped,
      ...active.map((name) => failed(name, 'indisponivel', 'Docker não está disponível')),
    ]
  if (active.some((name) => networkTools.has(name))) assertTargets(loaded)
  const { plans, notes } = plansFor(loaded, active, toolsDir)
  const pull = options.pull ?? false
  const staticRuns = plans
    .filter((plan) => !networkTools.has(plan.tool))
    .map((plan) => execute(plan, toolsDir, pull))
  const chain = (async () => {
    const results: ToolExecution[] = []
    for (const plan of plans.filter((item) => networkTools.has(item.tool)))
      results.push(await execute(plan, toolsDir, pull))
    return results
  })()
  return [...skipped, ...notes, ...(await Promise.all([...staticRuns, chain])).flat()]
}

/** Run the selected scanners: static ones in parallel, network ones in sequence to respect the rate limit. */
export async function runTools(
  loaded: LoadedMission,
  options: RunOptions = {},
): Promise<ToolExecution[]> {
  const toolsDir = join(loaded.dir, 'ferramentas')
  rmSync(toolsDir, { recursive: true, force: true })
  rmSync(join(loaded.dir, 'execucoes.json'), { force: true })
  mkdirSync(toolsDir, { recursive: true })
  const executions = await runSelected(loaded, options, toolsDir)
  writeJsonFile(join(loaded.dir, 'execucoes.json'), executions)
  return executions
}
