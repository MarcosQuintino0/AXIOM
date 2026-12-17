import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseFindings } from '../../src/contracts/security.js'
import { pocProblems, pocReport } from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { proofScript } from '../../src/modules/security/report/proofs.js'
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

/** Only the hard-rule errors of one proof, joined, or an empty string. */
export function proofErrors(steps: string[], options: ProofOptions = {}): string {
  const { file, mission } = buildProof(steps, options)
  return pocProblems(file, mission).join(' | ')
}

/** Errors and warnings of one proof (what the CLI prints), joined, or an empty string. */
export function proofProblems(steps: string[], options: ProofOptions = {}): string {
  return proofNotes(steps, options)
}

/** Errors and warnings of a checked file, joined: for tests about messages of any weight. */
export function reportNotes(
  file: ReturnType<typeof buildProof>['file'],
  mission: ReturnType<typeof baseMission>,
  sources: readonly string[] = [],
): string {
  const report = pocReport(file, mission, sources)
  return [...report.errors, ...report.warnings].join(' | ')
}

/** Like proofProblems, but warnings count too. */
export function proofNotes(steps: string[], options: ProofOptions = {}): string {
  const { file, mission } = buildProof(steps, options)
  return reportNotes(file, mission)
}

/** Run provas.sh from a fresh folder with a fake FONTES tree; returns what was left behind. */
export function runWithSources(steps: string[]) {
  const parent = mkdtempSync(join(tmpdir(), 'qa-v10-'))
  const sources = join(parent, 'fontes')
  mkdirSync(join(sources, 'app'), { recursive: true })
  writeFileSync(join(sources, 'app', 'a.py'), 'x = 1\ny = 2\n')
  const mission = baseMission({ fontes: [sources.replaceAll('\\', '/')] })
  const built = buildProof(steps, { mission }).file
  const place = sources.replaceAll('\\', '/')
  const file = {
    ...built,
    preparacao: {
      ...built.preparacao,
      variaveis: built.preparacao.variaveis.map((item) =>
        item.nome === 'FONTES' ? { ...item, bash: `export FONTES='${place}'` } : item,
      ),
    },
  }
  const dir = join(parent, 'work')
  mkdirSync(dir)
  writeFileSync(join(dir, 'provas.sh'), proofScript(file, mission, '.'))
  const run = spawnSync('bash', [join(dir, 'provas.sh')], {
    cwd: parent,
    encoding: 'utf8',
    input: '',
    timeout: 60_000,
    env: { ...process.env, FONTES: sources.replaceAll('\\', '/') },
  })
  return { output: run.stdout + run.stderr, sources, dir, parent }
}
