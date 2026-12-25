import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import type { Comparacao } from '../contracts/performance.js'
import { read, save } from '../core/persistence/json.js'
import {
  apiOutcome,
  assertSafeToLoad,
  bridge,
  buildMap,
  COMPARE_DEPS,
  compareDependentJoint,
  compareJoint,
  compareScreens,
  compareVersions,
  createK6Skeleton,
  DEFAULT_PAIRS,
  DEFAULT_STABILITY_ROUNDS,
  describeDiagnosis,
  describeScreen,
  diagnoseRunning,
  healthNotice,
  jointOutcome,
  k6FolderProblems,
  type LoadedPerformanceMission,
  loadPerformanceMission,
  loadProblems,
  loadScreenMission,
  measureScreen,
  parseProbeFile,
  proveQuickly,
  rehearsalOutcome,
  rehearseScreens,
  renderMap,
  runRound,
  runScreen,
  screenOutcome,
  UnstableEnvironment,
  withServer,
} from '../modules/performance/index.js'
import {
  describeIdentity,
  linkedProbeFile,
  previewEquivalence,
  suggestExclusions,
} from './performance-equivalence.js'
import { triedHypotheses, withRecord } from './performance-hypotheses.js'

const USAGE = `Uso: qa performance ETAPA --missao missao.json
Etapas: conferir [--rapido] | mapear | hipoteses | esqueleto-k6 [--pasta DIR] | medir --teste arquivo --versao nome [--id nome] | diagnosticar --versao nome --requisicoes arquivo.json [--id nome] | comparar --teste arquivo --api "GET /x" --original a --alterada b [--pares 5] [--equivalencia requisicoes.json [--vinculo link.json]] [--estabilidade 2] [--id nome] | comparar --rapido --api "GET /x" --equivalencia requisicoes.json --original a --alterada b [--vinculo link.json] [--restaurar-uma-vez] [--id nome] | identidade | conferir-equivalencia --api "GET /x" --equivalencia requisicoes.json --vinculo link.json | sugerir-exclusoes --api "GET /x" --equivalencia requisicoes.json --vinculo link.json | tela --roteiro tela.json --ambiente nome [--versao nome] --id nome | medir-tela --roteiro tela.json --versao nome [--versao-api original] [--visitas 5] [--id nome] | comparar-tela --roteiro tela.json --original a --alterada b --medida dados-prontos|conteudo-principal|tela-travada|tela-pulando --id nome [--visita primeira|retorno] [--pares 5] [--visitas 5] [--versao-api original] [--ensaio] | comparar-conjunto --roteiro tela.json --api-alterada a --tela-alterada t --medida dados-prontos --id nome [--api-original original] [--tela-original original] [--visita primeira|retorno] [--pares 5] [--visitas 5] [--tela-depende-da-api] | ponte --medida-tela id | relatorio --achados achados.json`

function parse(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      missao: { type: 'string' },
      pasta: { type: 'string' },
      teste: { type: 'string' },
      versao: { type: 'string' },
      requisicoes: { type: 'string' },
      api: { type: 'string' },
      original: { type: 'string' },
      alterada: { type: 'string' },
      pares: { type: 'string' },
      estabilidade: { type: 'string' },
      equivalencia: { type: 'string' },
      vinculo: { type: 'string' },
      achados: { type: 'string' },
      roteiro: { type: 'string' },
      ambiente: { type: 'string' },
      visitas: { type: 'string' },
      'versao-api': { type: 'string' },
      'api-alterada': { type: 'string' },
      'api-original': { type: 'string' },
      'tela-alterada': { type: 'string' },
      'tela-original': { type: 'string' },
      'medida-tela': { type: 'string' },
      medida: { type: 'string' },
      visita: { type: 'string' },
      ensaio: { type: 'boolean' },
      rapido: { type: 'boolean' },
      'restaurar-uma-vez': { type: 'boolean' },
      'tela-depende-da-api': { type: 'boolean' },
      id: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
}

type Parsed = ReturnType<typeof parse>['values']
type Values = Omit<
  Parsed,
  'help' | 'ensaio' | 'rapido' | 'restaurar-uma-vez' | 'tela-depende-da-api'
>
type Stage = (loaded: LoadedPerformanceMission, values: Parsed) => Promise<string> | string

function need(values: Values, name: keyof Values): string {
  const value = values[name]
  if (!value) throw new Error(`Informe --${name}.\n${USAGE}`)
  return value
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)

const probeFile = (loaded: LoadedPerformanceMission, path: string) =>
  parseProbeFile(read(resolve(loaded.cwd, path)))

function check(loaded: LoadedPerformanceMission, { rapido }: Parsed): string {
  const { mission } = loaded
  const problems = loadProblems(loaded, undefined, !rapido)
  if (problems.length)
    return [
      `${problems.length} problema(s): carga recusada. A missão é válida para leitura de código.`,
      ...problems.map((problem) => '- ' + problem),
    ].join('\n')
  return [
    `Missão válida: ${mission.produto}, autorização de ${mission.autorizacao.responsavel} até ${mission.autorizacao.fim}.`,
    `${rapido ? 'Prova rápida liberada' : 'Carga liberada'} em ${mission.api.endereco}, até ${mission.limites.requisicoes_por_segundo} req/s e ${mission.limites.minutos} min por rodada.`,
    healthNotice(mission.api),
    `Versões: ${Object.keys(mission.versoes).join(', ')}. Pasta do k6: ${resolve(loaded.cwd, mission.pasta_k6)}.`,
    `Resultados em: ${loaded.dir}`,
  ].join('\n')
}

/** `conferir` is the check of the load side; a mission with only the screen block has none. */
function screenOnlyCheck(values: Values, cwd: string): string | undefined {
  const path = resolve(cwd, need(values, 'missao'))
  const raw = read<{ frontend?: unknown; pasta_k6?: unknown }>(path)
  if (!raw.frontend || raw.pasta_k6 !== undefined) return undefined
  const { mission } = loadScreenMission(path, cwd)
  return `Missão só de tela válida: ${mission.produto}. "conferir" é do lado da API (carga) e não se aplica aqui: use medir-tela e comparar-tela, que conferem a missão antes de abrir qualquer coisa.`
}

/** New k6 files follow the rule of `pasta_k6`: inside the product only when the mission says so. */
function skeleton(values: Values, cwd: string): string {
  const loaded = loadPerformanceMission(need(values, 'missao'), cwd)
  const folder = resolve(cwd, values.pasta ?? loaded.mission.pasta_k6)
  const [problem] = k6FolderProblems(loaded, folder)
  if (problem) throw new Error(problem)
  return createK6Skeleton(folder)
}

function mapStage(loaded: LoadedPerformanceMission): string {
  const map = buildMap(loaded.sources, loaded.mission.openapi, loaded.cwd)
  save(join(loaded.dir, 'mapa.json'), map)
  writeFileSync(join(loaded.dir, 'mapa.md'), renderMap(map))
  const top = map.endpoints
    .slice(0, 5)
    .map((item) => `${item.metodo} ${item.caminho} (${item.pontos})`)
  return [
    `Mapa pronto: ${map.arquivos} arquivos, ${map.endpoints.length} endpoints, ${map.sinais.length} sinais (pistas, não achados).`,
    `Primeiros: ${top.join('; ') || 'nenhum'}.`,
    `Leia ${join(loaded.dir, 'mapa.md')}.`,
  ].join('\n')
}

async function measure(loaded: LoadedPerformanceMission, values: Values): Promise<string> {
  const teste = need(values, 'teste')
  const versao = need(values, 'versao')
  assertSafeToLoad(loaded, [versao])
  const id = values.id ?? `${basename(teste).split('.')[0]}-${versao}-${stamp()}`
  const round = await runRound(loaded, { id, versao, teste })
  return `Rodada ${id}: ${round.respostas} respostas, ${round.requisicoes_por_segundo} req/s, p95 ${round.p95_ms} ms, p99 ${round.p99_ms} ms, erros ${round.erros_percentual}%, descartadas ${round.descartadas}.`
}

async function diagnose(loaded: LoadedPerformanceMission, values: Values): Promise<string> {
  const versao = need(values, 'versao')
  const file = probeFile(loaded, need(values, 'requisicoes'))
  assertSafeToLoad(loaded, [versao])
  const id = values.id ?? `diag-${versao}-${stamp()}`
  const folder = join(loaded.dir, 'diagnosticos')
  mkdirSync(folder, { recursive: true })
  const refused: string[] = []
  const results = await withServer(loaded, versao, join(folder, id + '.servidor.log'), (env) =>
    diagnoseRunning({
      file,
      requests: file.requisicoes,
      base: loaded.mission.api.endereco,
      database: loaded.mission.banco!,
      env,
      onRefused: (request, status) =>
        refused.push(`${request}: respondeu ${status}, sem consultas para contar`),
    }),
  )
  save(join(folder, id + '.json'), { id, versao, requisicoes: results })
  return [
    ...results.map(describeDiagnosis),
    ...refused,
    'Detalhes e planos: ' + join(folder, id + '.json'),
  ].join('\n')
}

function describe(result: Comparacao): string {
  const { resumo, veredito } = result
  return [
    `Comparação ${result.id}: ${veredito.situacao.toUpperCase()}`,
    `${result.medida_principal === 'mediana' ? 'tempo típico' : result.medida_principal}: ${resumo.original_ms} ms para ${resumo.alterada_ms} ms (ganho ${resumo.ganho_percentual}%), ${resumo.pares_favoraveis}/${result.pares.length} pares a favor.`,
    ...veredito.motivos.map((reason) => '- ' + reason),
    ...(result.mudanca ? ['Diff do que foi medido: ' + result.mudanca.arquivo] : []),
  ].join('\n')
}

/** Options that only the load test has, so a quick proof does not ignore them in silence. */
const LOAD_ONLY = ['teste', 'pares', 'estabilidade'] as const

const linkFiles = (values: Values) => ({
  api: need(values, 'api'),
  equivalencia: need(values, 'equivalencia'),
  vinculo: need(values, 'vinculo'),
})

/** Requests of a comparison. With a link, the instance that was checked is the one returned. */
async function comparedRequests(
  loaded: LoadedPerformanceMission,
  values: Values,
): Promise<ReturnType<typeof probeFile>> {
  if (values.vinculo === undefined) return probeFile(loaded, need(values, 'equivalencia'))
  return linkedProbeFile(loaded, { ...linkFiles(values), original: need(values, 'original') })
}

async function measureComparison(
  loaded: LoadedPerformanceMission,
  values: Parsed,
  shared: Pick<Parameters<typeof proveQuickly>[1], 'id' | 'api' | 'original' | 'alterada'>,
): Promise<Comparacao> {
  const progress = (message: string) => process.stderr.write(`[performance] ${message}\n`)
  if (values.rapido) {
    const extra = LOAD_ONLY.find((name) => values[name] !== undefined)
    if (extra) throw new Error(`--${extra} não se usa com --rapido`)
    const requisicoes = await comparedRequests(loaded, values)
    const restaurarUmaVez = values['restaurar-uma-vez'] === true
    return proveQuickly(loaded, { ...shared, requisicoes, restaurarUmaVez, progress })
  }
  if (values['restaurar-uma-vez']) throw new Error('--restaurar-uma-vez só vale com --rapido')
  // A link without requests has nothing to check, so it is refused instead of ignored.
  const compared = Boolean(values.equivalencia) || values.vinculo !== undefined
  return compareVersions(loaded, {
    ...shared,
    teste: need(values, 'teste'),
    pares: Number(values.pares ?? DEFAULT_PAIRS),
    estabilidade: Number(values.estabilidade ?? DEFAULT_STABILITY_ROUNDS),
    ...(compared ? { requisicoes: await comparedRequests(loaded, values) } : {}),
    progress,
  })
}

async function compare(loaded: LoadedPerformanceMission, values: Parsed): Promise<string> {
  const alterada = need(values, 'alterada')
  const shared = {
    id: values.id ?? `cmp-${alterada}-${stamp()}`,
    api: need(values, 'api'),
    original: need(values, 'original'),
    alterada,
  }
  const { versoes } = loaded.mission
  try {
    const result = await measureComparison(loaded, values, shared)
    return withRecord(loaded, apiOutcome(result, versoes), describe(result))
  } catch (error) {
    if (!(error instanceof UnstableEnvironment)) throw error
    const outcome = {
      id: shared.id,
      alvo: shared.api,
      hipotese: versoes[alterada]?.descricao ?? alterada,
      diffs: [`comparacoes/${shared.id}.diff`],
      situacao: 'nao-medido' as const,
      motivos: ['o computador oscilou demais durante o teste'],
    }
    throw new Error(withRecord(loaded, outcome, error.message), { cause: error })
  }
}

async function screen(loaded: LoadedPerformanceMission, values: Values): Promise<string> {
  const result = await runScreen(loaded, {
    script: read(resolve(loaded.cwd, need(values, 'roteiro'))),
    ambiente: need(values, 'ambiente'),
    versao: values.versao,
    id: need(values, 'id'),
  })
  return describeScreen(result)
}

async function measureTela(values: Values, cwd: string): Promise<string> {
  const loaded = loadScreenMission(need(values, 'missao'), cwd)
  const result = await measureScreen(loaded, {
    script: read(resolve(loaded.cwd, need(values, 'roteiro'))),
    versao: need(values, 'versao'),
    versaoApi: values['versao-api'],
    id: values.id,
    ...(values.visitas ? { visits: Number(values.visitas) } : {}),
  })
  return result.text
}

async function compareTela(values: Parsed, cwd: string): Promise<string> {
  const loaded = loadScreenMission(need(values, 'missao'), cwd)
  const request = {
    script: read(resolve(loaded.cwd, need(values, 'roteiro'))),
    original: need(values, 'original'),
    alterada: need(values, 'alterada'),
    medida: need(values, 'medida'),
    id: need(values, 'id'),
    visita: values.visita,
    versaoApi: values['versao-api'],
    ...(values.pares ? { pares: Number(values.pares) } : {}),
    ...(values.visitas ? { visits: Number(values.visitas) } : {}),
  }
  const { versoes } = loaded.mission.frontend
  if (values.ensaio) {
    const { rehearsal, text } = await rehearseScreens(loaded, request, screenDeps())
    return withRecord(loaded, rehearsalOutcome(rehearsal, versoes), text)
  }
  const { comparison, text } = await compareScreens(loaded, request, screenDeps())
  return withRecord(loaded, screenOutcome(comparison, versoes), text)
}

const screenDeps = () => ({
  ...COMPARE_DEPS,
  progress: (message: string) => process.stderr.write(`[performance] ${message}\n`),
})

async function compareBoth(values: Parsed, cwd: string): Promise<string> {
  const loaded = loadScreenMission(need(values, 'missao'), cwd)
  const run = values['tela-depende-da-api'] ? compareDependentJoint : compareJoint
  const request = {
    script: read(resolve(loaded.cwd, need(values, 'roteiro'))),
    apiAlterada: need(values, 'api-alterada'),
    telaAlterada: need(values, 'tela-alterada'),
    apiOriginal: values['api-original'],
    telaOriginal: values['tela-original'],
    medida: need(values, 'medida'),
    id: need(values, 'id'),
    visita: values.visita,
    ...(values.pares ? { pares: Number(values.pares) } : {}),
    ...(values.visitas ? { visits: Number(values.visitas) } : {}),
  }
  const { comparison, text } = await run(loaded, request, screenDeps())
  const versions = { api: loaded.mission.versoes, tela: loaded.mission.frontend.versoes }
  return withRecord(loaded, jointOutcome(comparison, versions), text)
}

function bridgeStage(values: Values, cwd: string): string {
  const loaded = loadScreenMission(need(values, 'missao'), cwd)
  return bridge(loaded, need(values, 'medida-tela'))
}

/** The report accepts a mission with only the screen block, so it loads the mission itself. */
async function report(values: Values, cwd: string): Promise<string> {
  const { renderReports } = await import('../modules/performance/report/index.js')
  const { loadReportMission } = await import('../modules/performance/report/mission.js')
  const loaded = loadReportMission(need(values, 'missao'), cwd)
  const files = await renderReports(loaded, resolve(loaded.cwd, need(values, 'achados')))
  return [
    'Relatórios gerados:',
    files.resultado,
    files.resumo,
    files.painel,
    ...files.chamados,
    ...files.avisos.map((warning) => 'Atenção: ' + warning),
  ].join('\n')
}

const STAGES: Record<string, Stage> = {
  conferir: check,
  mapear: mapStage,
  medir: measure,
  diagnosticar: diagnose,
  comparar: compare,
  tela: screen,
}

/** The read-only stages of a link refuse any other option instead of ignoring it. */
function onlyOptions(values: Values, allowed: readonly (keyof Values)[]): void {
  const extra = Object.keys(values).find((name) => !allowed.some((item) => item === name))
  if (extra) throw new Error(`--${extra} não se usa nesta etapa`)
}

function identityStage(values: Values, cwd: string): string {
  onlyOptions(values, ['missao'])
  return describeIdentity(need(values, 'missao'), cwd)
}

/** Stages that only read the link and the requests take the same arguments. */
const linkStage =
  (run: typeof previewEquivalence) =>
  async (values: Values, cwd: string): Promise<string> => {
    onlyOptions(values, ['missao', 'api', 'equivalencia', 'vinculo'])
    return run(need(values, 'missao'), cwd, linkFiles(values))
  }

/** Stages that check a knowledge link. Elsewhere the option would be ignored in silence. */
const LINKED_STAGES = ['comparar', 'conferir-equivalencia', 'sugerir-exclusoes']

/** Commands that need only part of the mission, so each one loads it on its own. */
const COMMANDS: Record<string, (values: Values, cwd: string) => string | Promise<string>> = {
  'esqueleto-k6': skeleton,
  hipoteses: (values, cwd) => triedHypotheses(need(values, 'missao'), cwd),
  identidade: identityStage,
  'conferir-equivalencia': linkStage(previewEquivalence),
  'sugerir-exclusoes': linkStage(suggestExclusions),
  'medir-tela': measureTela,
  'comparar-tela': compareTela,
  'comparar-conjunto': compareBoth,
  ponte: bridgeStage,
  relatorio: report,
}

/** The entry of a table with this very name, never one inherited from Object. */
const entry = <Item>(table: Record<string, Item>, name: string): Item | undefined =>
  Object.hasOwn(table, name) ? table[name] : undefined

/** Run one performance stage. All load goes through the mission checks. */
export async function performanceCommand(args: string[], cwd: string): Promise<string> {
  const { values, positionals } = parse(args)
  if (values.help) return USAGE
  const [name = ''] = positionals
  if (values.vinculo !== undefined && !LINKED_STAGES.includes(name))
    throw new Error('--vinculo só vale em comparar, conferir-equivalencia e sugerir-exclusoes')
  const answer = name === 'conferir' && screenOnlyCheck(values, cwd)
  if (answer) return answer
  const command = entry(COMMANDS, name)
  if (command) return command(values, cwd)
  const stage = entry(STAGES, name)
  if (!stage) throw new Error(USAGE)
  return stage(loadPerformanceMission(need(values, 'missao'), cwd), values)
}
