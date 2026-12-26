/* The technical package: every selected file, what it means and the SHA-256 of each one. */
import { createHash } from 'node:crypto'

import { type ArchiveEntry, zipOf } from './archive.js'
import type { Attachment } from './attachments.js'
import type { ContentReader } from './content.js'
import type { Draft } from './draft.js'
import type { CaseStanding, DeliveryCase } from './model.js'
import { safeJson } from './privacy.js'

const digestOf = (body: Buffer) => createHash('sha256').update(body).digest('hex')

const standings: Readonly<Record<CaseStanding, string>> = {
  failure: 'falha-confirmada',
  repeated: 'falha-repetida-pelo-revisor',
  additional: 'achado-adicional',
  passed: 'passou',
  inconclusive: 'sem-conclusao',
}
/** What one execution compared. Only the case concludes, so this is never called a failure. */
const comparisons = { passed: 'igual', failed: 'diferente', unknown: 'sem-comparacao' } as const

function conclusionOf({ standing, result, proves }: DeliveryCase) {
  return { conclusao: standings[standing], resultado: result, oQueComprova: proves }
}

function executionsOf({ material, selected, view }: Draft, written: Map<string, string>) {
  const chosen = new Map(selected.map((item) => [item.id, item]))
  const fileOf = (item: Attachment) => ({
    arquivo: item.path,
    titulo: item.title,
    tipo: item.kind,
    sha256: written.get(item.path) ?? '',
    ...(item.original && { sha256NoCofre: item.original }),
  })
  return material.cases.map((item) => ({
    caso: item.view.spec.id,
    titulo: item.view.spec.title,
    noPlano: !item.extra,
    ...view.cases.filter(({ id }) => id === item.view.spec.id).map(conclusionOf)[0],
    execucoes: item.executions.map(({ result, proof }) => ({
      agente: result.agent,
      papel: result.role,
      rodada: result.round,
      comparacao: comparisons[result.status],
      horario: result.time,
      evidencia: result.evidence,
      sha256DaEvidencia: result.digest,
      prova: proof && {
        id: proof.id,
        inicio: proof.started,
        fim: proof.ended,
        repeteAProva: proof.reproduces,
        lacunas: proof.gaps,
        arquivos: [
          ...proof.media.map((media) => media.id),
          `${proof.id}-steps`,
          `${proof.id}-api`,
        ].flatMap((id) => {
          const file = chosen.get(id)
          return file ? [fileOf(file)] : []
        }),
      },
    })),
  }))
}

function metadata(draft: Draft, written: Map<string, string>, created: string): string {
  const { view, selected, material } = draft
  const { attempt } = material
  return safeJson({
    formato: 'axiom.entrega/1',
    criadoEm: created,
    ambiente: 'Mercado Demo, laboratório local com dados sintéticos',
    chamado: { numero: view.ticketNumber, titulo: view.title },
    investigacao: {
      id: attempt.id,
      tipo: attempt.kind,
      origem: attempt.origin,
      versao: attempt.version,
      base: attempt.base,
      geracaoDaBase: attempt.generation,
      criada: attempt.created,
      terminou: attempt.ended,
      resultado: view.verdict,
      revisao: attempt.review,
    },
    conclusao: view.headline,
    textoEditadoPorPessoa: view.edited,
    cobertura: view.coverage,
    naoProvado: view.limits,
    ...(view.readings.length > 0 && {
      opiniaoDosAgentes: view.readings.map(({ title, text }) => ({ autor: title, texto: text })),
    }),
    impactoDasFontes: view.sources,
    casos: executionsOf(draft, written),
    anexosNaoIncluidos: view.attachments.length - selected.length,
  })
}

const guide = (draft: Draft) =>
  [
    `Pacote técnico do chamado #${draft.view.ticketNumber}, investigação ${draft.view.attempt}`,
    '',
    'relatorio.pdf      relatório para leitura, com as imagens escolhidas',
    'resumo.txt         texto revisado, pronto para copiar',
    'metadados.json     casos, execuções, evidências e a lista de arquivos',
    'casos/             imagens, vídeos, passos e chamadas de API de cada execução',
    'SHA256SUMS.txt     código de conferência de cada arquivo',
    '',
    'Para conferir os arquivos: sha256sum -c SHA256SUMS.txt',
    'Os dados são sintéticos. Credenciais, dados pessoais e pastas locais são ocultados.',
    '',
  ].join('\n')

/** Build the package from the same bytes that the report uses. */
export function packageOf(
  draft: Draft,
  reader: ContentReader,
  report: { pdf: Buffer; created: string },
): Buffer {
  const text = (name: string, content: string): ArchiveEntry => ({
    name,
    body: Buffer.from(content),
  })
  const media = draft.selected.map((item) => ({ name: item.path, body: reader.read(item) }))
  const written = new Map(media.map((entry) => [entry.name, digestOf(entry.body)]))
  const entries = [
    text('LEIA-ME.txt', guide(draft)),
    { name: 'relatorio.pdf', body: report.pdf },
    text('resumo.txt', draft.view.text + '\n'),
    text('metadados.json', metadata(draft, written, report.created)),
    ...media,
  ]
  const sums = entries.map((entry) => `${digestOf(entry.body)}  ${entry.name}\n`).join('')
  return zipOf([...entries, text('SHA256SUMS.txt', sums)], new Date(report.created))
}
