import type { Comparacao } from '../../../contracts/performance.js'
import type { AchadoDeTela } from '../../../contracts/screen-finding.js'
import { type Attachment, loadAttachment } from './attachments.js'
import { type Coverage, coverageOf, type LoadTest } from './load-tests.js'
import { type AttemptSource, loadAttempts, type ScreenAttempt } from './screen-attempts.js'
import { loadScreenEvidence, type ScreenEvidence } from './screen-evidence.js'
import { withheld } from './screen-reasons.js'
import { screenPath } from './screen-words.js'
import { type ServerChange, serverChange, type ServerSource } from './server-change.js'
import type { Problems } from './shape.js'

export type { ScreenAttempt } from './screen-attempts.js'

export interface ScreenFinding {
  achado: AchadoDeTela
  evidence: ScreenEvidence
  /** Only a proven change, with a reliable behaviour check, becomes a ticket. */
  chamado: boolean
  anexos: ReadonlyMap<string, Attachment>
  /** API load tests made with the calls of the changed screen. */
  testes: LoadTest[]
  /** Routes that receive more calls and have no load test. */
  semTeste: string[]
  /** Pictures as data URIs, when the finding cites them. */
  imagens: { antes: string; depois: string } | null
  /** Server change that goes in the same ticket. */
  servidor: ServerChange | null
}

export interface ScreenReport {
  achados: ScreenFinding[]
  tentativas: ScreenAttempt[]
}

export interface ScreenLoad {
  folder: string
  versions: ReadonlySet<string>
  findings: AchadoDeTela[]
  descricoes: ReadonlyMap<string, string>
  /** The mission has API load tests. */
  k6: boolean
  /** Comparisons cited in `comparacao_api`, already checked, by ID. */
  comparisons: ReadonlyMap<string, Comparacao>
  /** Routes that whole screen measurements ask to test again, by finding ID. */
  demanded: ReadonlyMap<string, readonly string[]>
  problems: Problems
  /** Reason of each comparison declared in `substituidas`, by ID. */
  replaced: ReadonlyMap<string, string>
  server: ServerSource
  /** Masks secrets in every text shown to people. */
  mask: <Value>(value: Value) => Value
}

async function picture(load: ScreenLoad, where: string, file: string): Promise<string> {
  const found = await loadAttachment(load.folder, file)
  if (found.tipo === 'imagem') return found.dados
  load.problems.add(where, `"${file}" não é uma imagem dentro da pasta de evidências`)
  return ''
}

/** Routes the changed screen asks more of, and the load tests that cover them. */
function coverage(load: ScreenLoad, achado: AchadoDeTela, evidence: ScreenEvidence): Coverage {
  const rotas = [...(load.k6 ? evidence.rotas : []), ...(load.demanded.get(achado.id) ?? [])]
  return coverageOf(
    { achado: achado.id, rotas: [...new Set(rotas)], cited: achado.comparacao_api ?? [] },
    load.comparisons,
    load.problems,
  )
}

async function screenFinding(
  load: ScreenLoad,
  achado: AchadoDeTela,
  evidence: ScreenEvidence,
): Promise<ScreenFinding> {
  const anexos = new Map<string, Attachment>()
  for (const item of achado.evidencias)
    if (item.tipo === 'arquivo')
      anexos.set(item.id, load.mask(await loadAttachment(load.folder, item.arquivo)))
  const { imagens } = achado
  const { tests, untested } = coverage(load, achado, evidence)
  return {
    achado: load.mask(achado),
    evidence: {
      ...evidence,
      comparison: load.mask(evidence.comparison),
      diff: load.mask(evidence.diff),
    },
    chamado: withheld(evidence, untested).length === 0,
    testes: load.mask(tests),
    semTeste: untested,
    anexos,
    servidor: load.mask(serverChange(load.server, { achado, evidence }, load.problems)),
    imagens: imagens
      ? {
          antes: await picture(load, achado.id, imagens.antes),
          depois: await picture(load, achado.id, imagens.depois),
        }
      : null,
  }
}

const attemptSource = (load: ScreenLoad, achados: readonly ScreenFinding[]): AttemptSource => ({
  ...load,
  untested: new Map(achados.map((item) => [item.achado.comparacao, item.semTeste])),
  telas: new Map(
    achados.map(({ achado, evidence }) => [screenPath(evidence.comparison), achado.tela]),
  ),
})

/** Cited comparisons are refused when wrong; the others are only listed. */
export async function loadScreenReport(load: ScreenLoad): Promise<ScreenReport | null> {
  const achados: ScreenFinding[] = []
  for (const achado of load.findings) {
    const context = { folder: load.folder, versions: load.versions, problems: load.problems }
    const evidence = await loadScreenEvidence(context, achado.comparacao)
    if (evidence) achados.push(await screenFinding(load, achado, evidence))
  }
  const delivered = new Set(
    achados.filter((item) => item.chamado).map((item) => item.achado.comparacao),
  )
  const tentativas = await loadAttempts(attemptSource(load, achados), delivered)
  return achados.length || tentativas.length ? { achados, tentativas } : null
}
