import { writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { type FindingsFile, intensities } from '../contracts/security.js'
import {
  describeOutcome,
  parseBrowserScript,
  runBrowserCheck,
} from '../modules/security/browser-check.js'
import { burstRules, parseBurstSpec, readBurstFile, runBurst } from '../modules/security/burst.js'
import { severityProblems } from '../modules/security/cvss.js'
import { completeFindings } from '../modules/security/findings.js'
import {
  type LoadedMission,
  loadMission,
  readJsonFile,
  writeJsonFile,
} from '../modules/security/mission.js'
import { runTriage } from '../modules/security/pipeline.js'
import { canonicalFindings, pocReport } from '../modules/security/poc.js'
import { proofScript } from '../modules/security/report/proofs.js'
import { renderReport } from '../modules/security/report/render.js'
import { allTools, runTools } from '../modules/security/runner.js'
import { containerTarget, toolIntensity } from '../modules/security/scope.js'
import { buildSurface } from '../modules/security/surface/index.js'
import { renderSurface } from '../modules/security/surface/render.js'

const USAGE = `Uso: qa seguranca ETAPA --missao missao.json
Etapas: validar | mapa | varrer [--ferramentas a,b] [--baixar-imagens] | triagem | rajada --pedido pedido.json [--n 20] | navegador --roteiro roteiro.json | relatorio --achados achados.json [--saida relatorio.html] [--so-validar]`

function options(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      missao: { type: 'string' },
      achados: { type: 'string' },
      saida: { type: 'string' },
      ferramentas: { type: 'string' },
      pedido: { type: 'string' },
      roteiro: { type: 'string' },
      'so-validar': { type: 'boolean' },
      n: { type: 'string' },
      'baixar-imagens': { type: 'boolean' },
    },
  })
}

function validate(loaded: LoadedMission): string {
  const { mission } = loaded
  const level = intensities.indexOf(mission.intensidade)
  const permitted = allTools.filter(
    (tool) => intensities.indexOf(toolIntensity[tool] ?? 'ativo') <= level,
  )
  writeJsonFile(join(loaded.dir, 'missao-validada.json'), {
    validada_em: new Date().toISOString(),
    alvo: mission.alvo,
    intensidade: mission.intensidade,
    urls: mission.urls,
    urls_container: mission.urls_container ?? [],
  })
  return [
    `Missão válida: ${mission.alvo.nome} ${mission.alvo.versao}, intensidade ${mission.intensidade}, autorização até ${mission.periodo.fim}.`,
    `Escopo: ${mission.urls.join(', ')}${mission.exclusoes.length ? ' (exclui ' + mission.exclusoes.join(', ') + ')' : ''}.`,
    ...(mission.urls_container?.length
      ? [
          `Alvos nos contêineres: ${mission.urls.map((url, index) => `${url} -> ${containerTarget(mission, index).url}`).join('; ')}.`,
        ]
      : []),
    `Fontes: ${loaded.sources.length}. Limite: ${mission.limite_req_s} req/s, ${mission.max_minutos_por_ferramenta} min por ferramenta.`,
    `Ferramentas permitidas: ${permitted.join(', ')}.`,
    `Evidências em: ${loaded.dir}`,
  ].join('\n')
}

function surface(loaded: LoadedMission): string {
  const map = buildSurface(loaded.sources, loaded.cwd)
  writeFileSync(join(loaded.dir, 'mapa.md'), renderSurface(map))
  writeJsonFile(join(loaded.dir, 'mapa.json'), map)
  const open = map.routes.filter((route) => route.auth.length === 0).length
  const top = map.ranked
    .slice(0, 5)
    .map((item) => `${item.file} (${item.score})`)
    .join('; ')
  return [
    `Mapa pronto em ${map.elapsedMs} ms: ${map.files} arquivos, ${map.routes.length} rotas (${open} sem controle detectado), ${map.sinks.length} pontos sensíveis, ${map.secrets.length} segredos candidatos, ${map.graphql.length} operações GraphQL.`,
    `Prioridades: ${top || 'nenhuma'}.`,
    `Leia ${join(loaded.dir, 'mapa.md')} (até 8 KB) e depois só os trechos indicados. Dados completos em mapa.json.`,
  ].join('\n')
}

async function scan(
  loaded: LoadedMission,
  values: ReturnType<typeof options>['values'],
): Promise<string> {
  const tools = values.ferramentas
    ?.split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  const file = join(loaded.dir, 'varrer-resumo.txt')
  writeFileSync(file, 'varrer em andamento; este arquivo é reescrito ao terminar.\n')
  try {
    const runs = await runTools(loaded, { tools, pull: values['baixar-imagens'] === true })
    const lines = runs.map(
      (run) =>
        `${run.ferramenta}: ${run.status}${run.status === 'ok' ? ` em ${run.duracao_s} s` : run.nota ? ' — ' + run.nota : ''}`,
    )
    const summary = [...lines, runTriage(loaded).summary].join('\n')
    writeFileSync(file, summary + '\n')
    return summary + '\nResumo também em ' + file
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    writeFileSync(file, `varrer interrompido: ${reason}\n`)
    throw error
  }
}

async function burst(loaded: LoadedMission, values: ReturnType<typeof options>['values']) {
  if (!values.pedido) throw new Error('Informe --pedido pedido.json')
  const count = values.n === undefined ? undefined : Number(values.n)
  if (count !== undefined && !Number.isInteger(count))
    throw new Error('--n deve ser um número inteiro')
  const spec = parseBurstSpec(readBurstFile(resolve(loaded.cwd, values.pedido)), count)
  return runBurst(spec, loaded.mission, { logFile: join(loaded.dir, 'rajadas.jsonl') })
}

async function browse(
  loaded: LoadedMission,
  values: ReturnType<typeof options>['values'],
): Promise<string> {
  if (!values.roteiro) throw new Error('Informe --roteiro roteiro.json')
  const script = parseBrowserScript(readJsonFile(resolve(loaded.cwd, values.roteiro)))
  const outcome = await runBrowserCheck(script, loaded.mission, { evidenceDir: loaded.dir })
  return describeOutcome(outcome)
}

interface Validation {
  complete: FindingsFile | undefined
  problems: string[]
  warnings: string[]
}

/** Complete and validate the findings; every problem is collected, none stops the others. */
function validation(loaded: LoadedMission, input: unknown): Validation {
  try {
    const complete = completeFindings(loaded, input)
    const checked = pocReport(complete, loaded.mission, loaded.sources)
    const problems = [...checked.errors, ...severityProblems(complete.achados)]
    return {
      complete: problems.length
        ? complete
        : canonicalFindings(complete, loaded.mission, checked.fixes),
      problems,
      warnings: checked.warnings,
    }
  } catch (error) {
    return {
      complete: undefined,
      problems: [error instanceof Error ? error.message : String(error)],
      warnings: [],
    }
  }
}

/** Write provas.sh; a script that cannot be built is reported like any validation problem. */
/** Warnings never block; they follow the result, one line each. */
function withWarnings(text: string, warnings: readonly string[]): string {
  return warnings.length
    ? `${text}\n\nAvisos (${warnings.length}):\n- ${warnings.join('\n- ')}`
    : text
}

function proofsOrProblem(loaded: LoadedMission, complete: FindingsFile, dir: string): string {
  try {
    return `Sem problemas. Rode uma vez, após reiniciar o laboratório: bash ${writeProofs(loaded, complete, dir)}. Depois renderize sem --so-validar.`
  } catch (error) {
    return '1 problema(s):\n- ' + (error instanceof Error ? error.message : String(error))
  }
}

/** Write provas.sh next to the output; a script that cannot be built is a validation problem. */
/** The mission folder as seen from provas.sh, so the script carries no machine-specific path. */
function relativeMissionDir(proofs: string, missionFile: string): string {
  return relative(dirname(proofs), dirname(missionFile)).replaceAll('\\', '/') || '.'
}

function writeProofs(loaded: LoadedMission, complete: FindingsFile, dir: string): string {
  const proofs = join(dir, 'provas.sh')
  writeFileSync(
    proofs,
    proofScript(complete, loaded.mission, relativeMissionDir(proofs, loaded.file)),
  )
  return proofs
}

function report(loaded: LoadedMission, values: ReturnType<typeof options>['values']): string {
  if (!values.achados) throw new Error('Informe --achados achados.json')
  const input = readJsonFile(resolve(loaded.cwd, values.achados))
  const { complete, problems, warnings } = validation(loaded, input)
  const dir = dirname(resolve(loaded.cwd, values.saida ?? values.achados))
  if (values['so-validar']) {
    if (problems.length || !complete)
      return withWarnings(`${problems.length} problema(s):\n- ` + problems.join('\n- '), warnings)
    return withWarnings(proofsOrProblem(loaded, complete, dir), warnings)
  }
  if (problems.length || !complete)
    throw new Error('Achados fora das regras:\n- ' + problems.join('\n- '))
  const html = renderReport(complete, burstRules(loaded.mission))
  const output = values.saida ? resolve(loaded.cwd, values.saida) : join(dir, 'relatorio.html')
  writeFileSync(output, html)
  const proofs = writeProofs(loaded, complete, dirname(output))
  return withWarnings(
    `Relatório escrito em ${output} (${complete.achados.length} achados, ${Math.round(html.length / 1024)} KB). Roteiro executável em ${proofs}.`,
    warnings,
  )
}

/** Dispatch `qa seguranca ETAPA`. Every stage first loads and authorizes the mission. */
export async function securityCommand(args: string[], cwd = process.cwd()): Promise<string> {
  const { values, positionals } = options(args)
  const [stage] = positionals
  if (!stage || !values.missao) return USAGE
  const loaded = loadMission(values.missao, cwd)
  if (stage === 'validar') return validate(loaded)
  if (stage === 'mapa') return surface(loaded)
  if (stage === 'varrer') return scan(loaded, values)
  if (stage === 'triagem') return runTriage(loaded).summary
  if (stage === 'rajada') return burst(loaded, values)
  if (stage === 'navegador') return browse(loaded, values)
  if (stage === 'relatorio') return report(loaded, values)
  throw new Error('Etapa desconhecida: ' + stage + '\n' + USAGE)
}
