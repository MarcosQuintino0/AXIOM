import { parseFindings } from '../../src/contracts/security.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { baseMission, NOW } from './security-fixtures.js'

export interface ProofOptions {
  restauracao?: string
  sem?: string
  files?: { nome: string; conteudo: string }[]
  mission?: ReturnType<typeof baseMission>
  resumo?: string
  id?: string
  titulo?: string
  severidade?: string
  cwe?: string[]
  preparacao?: Record<string, unknown>
}

/** One finding with the given steps, completed like the CLI does before validation. */
export function buildProof(steps: string[], options: ProofOptions = {}) {
  const mission = options.mission ?? baseMission()
  const poc: Record<string, unknown> = {
    passos: steps.map((item) => ({ comando: item, esperado: 'x' })),
    corrigido: 'y',
    arquivos: options.files ?? [],
  }
  if (options.sem) poc['sem_alteracao_persistente'] = options.sem
  if (options.restauracao) poc['restauracao'] = options.restauracao
  const input = {
    preparacao: options.preparacao,
    achados: [
      {
        id: options.id ?? 'F1',
        titulo: options.titulo ?? 't',
        severidade: options.severidade ?? 'baixa',
        cwe: options.cwe,
        confianca: 'provavel',
        resumo: options.resumo ?? 'a',
        impacto: 'b',
        evidencia: 'c',
        poc,
      },
    ],
  }
  const context = { mission, executions: [], candidateCount: 0, now: NOW, sources: ['/src/app'] }
  return { file: parseFindings(fillFindings(input, context)), mission }
}

/** Every validation problem of one proof, joined, or an empty string. */
export function proofProblems(steps: string[], options: ProofOptions = {}): string {
  const { file, mission } = buildProof(steps, options)
  return pocProblems(file, mission).join(' | ')
}
