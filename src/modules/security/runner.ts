import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'

import type { SecurityMission, ToolExecution } from '../../contracts/security.js'
import { dockerAvailable, imagePresent, runContainer } from '../../tools/security/docker.js'
import { nmapPlan, nucleiPlan, zapApiPlan, zapBaselinePlan } from '../../tools/security/dynamic.js'
import { gitleaksPlan, semgrepPlan, trivyPlan } from '../../tools/security/static.js'
import type { PlanInput, ToolPlan } from '../../tools/security/types.js'
import type { LoadedMission } from './mission.js'
import { writeJsonFile } from './mission.js'
import {
  assertInScope,
  assertToolAllowed,
  networkTools,
  ScopeError,
  toolIntensity,
} from './scope.js'
import { collectSources } from './surface/walk.js'

export const allTools = Object.keys(toolIntensity)
const DEFAULT_TOOLS = ['semgrep', 'gitleaks', 'trivy', 'nmap', 'zap-baseline', 'nuclei']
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

/** URL the scanner container should use. Loopback services are reached through the host gateway. */
export function containerTarget(
  mission: SecurityMission,
  index: number,
): { url: string; gateway: boolean } {
  const given = mission.urls_container?.[index]
  if (given) return { url: given, gateway: false }
  const url = new URL(mission.urls[index] ?? '')
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (loopback) url.hostname = 'host.docker.internal'
  return { url: url.toString().replace(/\/$/, ''), gateway: loopback }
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

function findSpec(sources: readonly string[], cwd: string): string | undefined {
  const spec = collectSources(sources, cwd).manifests
  return spec.find((file) => SPEC_NAMES.test(basename(file.path)))?.path
}

function selectTools(
  requested: string[] | undefined,
  mission: SecurityMission,
  hasSource: boolean,
) {
  const names = requested ?? DEFAULT_TOOLS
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
  const levels = ['passivo', 'seguro', 'ativo']
  if (byDefault && needed && levels.indexOf(needed) > levels.indexOf(mission.intensidade))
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
  copyFileSync(join(loaded.cwd, spec), join(base.outDir, copy))
  return { notes: [], plans: [build({ ...base, targets: [first], specFile: copy })] }
}

function plansForTool(
  name: string,
  loaded: LoadedMission,
  base: BaseInput,
  urls: string[],
): PlanSet {
  const build = BUILDERS[name]!
  if (!networkTools.has(name)) return { notes: [], plans: [build({ ...base, targets: [] })] }
  if (name === 'nuclei') return { notes: [], plans: [build({ ...base, targets: urls })] }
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

/** Run the selected scanners: static ones in parallel, network ones in sequence to respect the rate limit. */
export async function runTools(
  loaded: LoadedMission,
  options: RunOptions = {},
): Promise<ToolExecution[]> {
  const { mission } = loaded
  const toolsDir = join(loaded.dir, 'ferramentas')
  mkdirSync(toolsDir, { recursive: true })
  const selected = selectTools(options.tools, mission, loaded.sources.length > 0)
  for (const url of mission.urls)
    if (selected.some((item) => networkTools.has(item.name) && !item.skip))
      assertInScope(url, mission)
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
  const executions = [...skipped, ...notes, ...(await Promise.all([...staticRuns, chain])).flat()]
  writeJsonFile(join(loaded.dir, 'execucoes.json'), executions)
  return executions
}
