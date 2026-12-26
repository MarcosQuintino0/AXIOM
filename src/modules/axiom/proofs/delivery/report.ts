/* The report that a person reads, from the reviewed text and the selected pictures. */
import { plural } from '../../format.js'
import type { Attachment } from './attachments.js'
import type { ContentReader } from './content.js'
import { type Block, pictureOf, type ReportDocument, type Tone } from './document.js'
import type { Draft } from './draft.js'
import type { DeliveryCase, SourceSummary } from './model.js'

/** Pictures stay in memory while the report is written, so their sum is bounded. */
const maxPictures = 60
const maxPictureBytes = 40 * 1024 * 1024

const tones: Readonly<Record<DeliveryCase['status'], Tone>> = {
  passed: 'pass',
  failed: 'fail',
  unknown: 'warn',
}

/** Pictures that fit, in order. The others are counted in the report and stay in the package. */
function fitting(selected: Attachment[]): Set<string> {
  const chosen = new Set<string>()
  let bytes = 0
  for (const item of selected.filter((entry) => entry.kind === 'image')) {
    if (chosen.size >= maxPictures || bytes + item.bytes > maxPictureBytes) break
    bytes += item.bytes
    chosen.add(item.id)
  }
  return chosen
}

const heading = (text: string, level: 1 | 2 = 1): Block => ({ kind: 'heading', level, text })
const list = (items: string[], numbered = false): Block[] =>
  items.length > 0 ? [{ kind: 'list', items, numbered }] : []

const fileNames = {
  image: ['imagem', 'imagens'],
  video: ['vídeo', 'vídeos'],
  trace: ['registro da captura', 'registros da captura'],
  api: ['registro de API', 'registros de API'],
  steps: ['registro de passos', 'registros de passos'],
} as const

/** Say which selected files exist only in the package, because paper cannot play a video. */
function packaged(files: Attachment[], shown: Set<string>): Block[] {
  const rest = files.filter((item) => !shown.has(item.id))
  const parts = Object.entries(fileNames).flatMap(([kind, [one, many]]) => {
    const count = rest.filter((item) => item.kind === kind).length
    return count > 0 ? [plural(count, one, many)] : []
  })
  if (parts.length === 0) return []
  const names = new Intl.ListFormat('pt-BR').format(parts)
  return [{ kind: 'text', text: `No pacote técnico deste caso: ${names}.` }]
}

function pictures(files: Attachment[], shown: Set<string>, reader: ContentReader): Block[] {
  return files
    .filter((item) => shown.has(item.id))
    .map((item): Block => {
      const picture = pictureOf(reader.read(item))
      if (!picture) return { kind: 'text', text: `${item.label}: a imagem não pôde ser mostrada.` }
      return { kind: 'picture', picture, caption: item.label }
    })
}

function caseBlocks(
  item: DeliveryCase,
  files: Attachment[],
  shown: Set<string>,
  reader: ContentReader,
) {
  const facts: [string, string][] = [
    ['Origem', item.origin],
    // An origin such as `Regra FIN-018` or `Critério de aceite 1` already names it.
    ['Regra', item.origin.includes(item.rule) || item.rule.startsWith('aceite-') ? '' : item.rule],
    ['Registro testado', item.subject],
    // Without a conclusion, the expected value is only what the case asked for.
    [item.status === 'unknown' ? 'Pedido pelo caso' : 'Esperado', item.expected],
    ['Observado', item.observed],
  ]
  const known = facts.filter(([, value]) => value !== '')
  const blocks: Block[] = [
    heading(`${item.id} · ${item.title}`, 2),
    { kind: 'notice', tone: tones[item.status], text: item.result },
    { kind: 'text', text: item.proves },
    { kind: 'facts', rows: known },
    ...(item.steps.length > 0 ? [{ kind: 'text', text: 'Passos executados' } as const] : []),
    ...list(item.steps, true),
    ...pictures(files, shown, reader),
    ...packaged(files, shown),
    ...(item.cautions.length > 0 ? [{ kind: 'text', text: 'Atenção' } as const] : []),
    ...list(item.cautions),
  ]
  return blocks
}

function sourceBlocks(sources: SourceSummary | undefined): Block[] {
  if (!sources) return []
  return [
    heading('Impacto lido das fontes'),
    { kind: 'text', text: sources.notice },
    ...list(sources.reached),
    ...(sources.gaps.length > 0 ? [heading('Lacunas das fontes', 2)] : []),
    ...list(sources.gaps),
  ]
}

const clock = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
const localTime = (iso: string) => (iso ? clock.format(new Date(iso)) : 'Sem registro')

/**
 * A section that an edited text left out always comes back. An intact one is not repeated, even
 * when it still has the words of an agent (`original`) that the report itself no longer tells.
 */
const unless = (text: string, title: string, lines: string[], original = lines): Block[] =>
  lines.every((line, index) => text.includes(line) || text.includes(original[index] ?? line))
    ? []
    : [heading(title), ...list(lines)]

/** Build the report with the saved text and only the selected files. */
export function reportOf(draft: Draft, reader: ContentReader, created: string): ReportDocument {
  const { view, selected } = draft
  const { attempt } = draft.material
  const shown = fitting(selected)
  return {
    title: `Validação do chamado #${view.ticketNumber}`,
    subtitle: `${view.title} · versão ${view.version}`,
    created,
    blocks: [
      { kind: 'notice', tone: tones[view.verdict], text: view.headline },
      {
        kind: 'facts',
        rows: [
          ['Ambiente', `Mercado Demo, laboratório ${attempt.base}, dados sintéticos`],
          ['Investigação', attempt.id],
          ['Terminou em', localTime(attempt.ended)],
          ['Relatório criado em', localTime(created)],
        ],
      },
      heading(view.edited ? 'Resumo revisado' : 'Resumo'),
      { kind: 'text', text: view.text },
      ...unless(view.text, 'Cobertura', view.coverage),
      ...unless(view.text, 'O que não foi provado', view.limits, draft.described.limits),
      ...sourceBlocks(draft.described.sources),
      { kind: 'page' },
      heading('Evidência por caso'),
      ...view.cases.flatMap((item) =>
        caseBlocks(
          item,
          selected.filter((file) => file.caseId === item.id),
          shown,
          reader,
        ),
      ),
    ],
  }
}
