import type { AchadoDeTela } from '../../../contracts/screen-finding.js'
import { type Attachment, loadAttachment } from './attachments.js'
import { type AttemptSource, loadAttempts, type ScreenAttempt } from './screen-attempts.js'
import { loadScreenEvidence, type ScreenEvidence } from './screen-evidence.js'
import { withheld } from './screen-reasons.js'
import { screenPath } from './screen-words.js'
import type { Problems } from './shape.js'

export type { ScreenAttempt } from './screen-attempts.js'

export interface ScreenFinding {
  achado: AchadoDeTela
  evidence: ScreenEvidence
  /** Only a proven change, with a reliable behaviour check, becomes a ticket. */
  chamado: boolean
  anexos: ReadonlyMap<string, Attachment>
  /** Pictures as data URIs, when the finding cites them. */
  imagens: { antes: string; depois: string } | null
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
  problems: Problems
  /** Masks secrets in every text shown to people. */
  mask: <Value>(value: Value) => Value
}

async function picture(load: ScreenLoad, where: string, file: string): Promise<string> {
  const found = await loadAttachment(load.folder, file)
  if (found.tipo === 'imagem') return found.dados
  load.problems.add(where, `"${file}" não é uma imagem dentro da pasta de evidências`)
  return ''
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
  return {
    achado: load.mask(achado),
    evidence: {
      ...evidence,
      comparison: load.mask(evidence.comparison),
      diff: load.mask(evidence.diff),
    },
    chamado: withheld(evidence, load.k6).length === 0,
    anexos,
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
