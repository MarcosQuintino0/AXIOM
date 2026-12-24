import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { cpus, freemem, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

import type {
  Braco,
  ComparacaoConjunta,
  ComparacaoConjuntaDependente,
} from '../../../contracts/screen-joint.js'
import type { VisitaMedida } from '../../../contracts/screen-measure.js'
import type { JointBlock } from './measures.js'
import { JOINT_FOLDER } from './prepare.js'
import { type ArmVisits, computeJoint } from './result.js'
import { blocksOf, type Run } from './session.js'

function savedVisits({ loaded }: Run, pasta: string): VisitaMedida[] {
  // type rationale: the file was written by this same run from measured visits.
  return JSON.parse(readFileSync(join(loaded.dir, pasta, 'visitas.json'), 'utf8')) as VisitaMedida[]
}

function visitsByArm(run: Run, blocks: readonly JointBlock[]): ArmVisits {
  const of = (arm: Braco) =>
    blocks.flatMap((block) => (block[arm] ? savedVisits(run, block[arm].pasta) : []))
  return { A: of('A'), B: of('B'), C: of('C'), D: of('D') }
}

function environment({ plan: { prepared }, state }: Run): Record<string, string> {
  return {
    sistema: `${platform()} ${release()}`,
    processador: `${cpus()[0]?.model ?? 'desconhecido'} (${cpus().length} núcleos)`,
    memoria_gb: String(Math.round(totalmem() / 2 ** 30)),
    memoria_livre_gb: (freemem() / 2 ** 30).toFixed(1),
    navegador: state.navegador ?? '',
    visitas_por_rodada: String(prepared.visits),
    blocos: String(state.completo ? (state.blocos?.length ?? 0) : prepared.pares),
    ...(prepared.warnings.length ? { avisos: prepared.warnings.join(' ') } : {}),
  }
}

const incomplete = (result: ComparacaoConjunta, total: number): ComparacaoConjunta => ({
  ...result,
  veredito: {
    situacao: 'inconclusivo',
    motivos: [
      `comparação INCOMPLETA: ${result.blocos.length} de ${total} blocos; repita o comando com o mesmo --id`,
    ],
  },
})

/** The comparison as it stands; a partial one says that it is incomplete. */
export function assemble(run: Run, mudancas: ComparacaoConjunta['mudancas']): ComparacaoConjunta {
  const { plan, state } = run
  const { prepared, api } = plan
  const blocos = blocksOf(run)
  const recorded = {
    medida_principal: prepared.medida,
    visita_principal: prepared.visita,
    comportamento: state.comportamento ?? null,
    comportamento_so_api: state.comportamentoApi ?? null,
    ...(plan.dependent ? { tela_depende_da_api: true } : {}),
  }
  const result: ComparacaoConjunta = {
    formato: 'performance-comparacao-conjunto-v1',
    id: prepared.id,
    nome: prepared.script.nome,
    caminho: prepared.script.caminho,
    perfil: prepared.script.perfil,
    versoes: { api, tela: { original: prepared.original, alterada: prepared.alterada } },
    ...recorded,
    ...computeJoint(recorded, {
      blocos,
      stability: state.estabilidade,
      visits: visitsByArm(run, blocos),
    }),
    // type rationale: C is missing only in a dependent run, which `dependentOf` then records without it.
    blocos: blocos as ComparacaoConjunta['blocos'],
    mudancas,
    ambiente: environment(run),
  }
  const seen = state.comportamento
  const refused = seen && (seen.reprovam.length > 0 || !seen.leitura_confiavel)
  return !state.completo && !refused ? incomplete(result, prepared.pares) : result
}

/** The same result without the situation that cannot exist, under its own format. */
export function dependentOf(result: ComparacaoConjunta): ComparacaoConjuntaDependente {
  const { resumo, divisao, ...rest } = result
  const { A, B, D, so_api, juntas } = resumo
  return {
    ...rest,
    formato: 'performance-comparacao-conjunto-dependente-v1',
    tela_depende_da_api: true,
    resumo: { A, B, D, so_api, juntas },
    divisao: { A: divisao.A, B: divisao.B, D: divisao.D },
  }
}

/** File of the joint comparison inside the mission folder. */
export const resultFile = ({ loaded, plan }: Run) =>
  join(loaded.dir, JOINT_FOLDER, plan.prepared.id + '.json')

/** Write through a temporary file, so a stopped run never leaves half a result. */
export function writeResult(
  run: Run,
  result: ComparacaoConjunta | ComparacaoConjuntaDependente,
): void {
  const file = resultFile(run)
  writeFileSync(file + '.parcial', JSON.stringify(result, null, 2) + '\n')
  renameSync(file + '.parcial', file)
}
