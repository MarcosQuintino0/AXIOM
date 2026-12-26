/** Files of the delivery, by scenario and execution, and what is marked now. */
import { esc } from '../design/components.js'
import { attachment } from '../design/proof.js'
import { block } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { DeliveryAttachment, DeliveryView } from '../proofs/delivery.js'
import type { Proof } from '../proofs/model.js'
import { caseMark } from './mission-plan.js'
import { executionName } from './proof-identity.js'
import { mediaHref, sizeOf } from './proof-shared.js'

const kindNames: Record<DeliveryAttachment['kind'], string> = {
  image: 'Imagem',
  video: 'Vídeo',
  trace: 'Registro da captura',
  api: 'Requisições',
  steps: 'Passos e dados',
}

/** How the person counts the files. `proofScript` repeats the count when a mark changes. */
const groups = [
  { id: 'video', one: 'vídeo', many: 'vídeos' },
  { id: 'image', one: 'imagem', many: 'imagens' },
  { id: 'data', one: 'arquivo de dados', many: 'arquivos de dados' },
] as const
const groupOf = ({ kind }: DeliveryAttachment) =>
  kind === 'video' || kind === 'image' ? kind : 'data'

type Chosen = ReadonlySet<string>
const markedIn = (items: DeliveryAttachment[], chosen: Chosen) =>
  items.filter((item) => item.available && chosen.has(item.id)).length

function fileBox(view: DeliveryView, item: DeliveryAttachment, chosen: Chosen) {
  return attachment({
    id: item.id,
    // The execution is already in the title of the group.
    label: item.label.slice(item.label.indexOf(': ') + 1).trim(),
    detail: item.note || `${kindNames[item.kind]} · ${sizeOf(item.bytes)}`,
    selected: chosen.has(item.id),
    available: item.available,
    image: item.kind === 'image' && item.available ? mediaHref(view.attempt, item.id) : undefined,
  })
}

interface Execution {
  id: string
  name: string
  items: DeliveryAttachment[]
  open: boolean
}

/** One execution. Closed files keep their marks and are sent with the form. */
function executionFiles(view: DeliveryView, { id, name, items, open }: Execution, chosen: Chosen) {
  const boxes = groups.map((group) => {
    const own = items.filter((item) => groupOf(item) === group.id)
    if (!own.length) return ''
    return `<div class="v2-attachments" data-group="${group.id}">${own.map((item) => fileBox(view, item, chosen)).join('')}</div>`
  })
  const lost = items.filter((item) => !item.available).length
  const missing = lost ? ` · ${plural(lost, 'indisponível', 'indisponíveis')}` : ''
  const count = `<small><span data-marked>${markedIn(items, chosen)}</span> de ${items.length} marcados${missing}</small>`
  return `<details class="v2-more" id="files-${esc(id)}"${open ? ' open' : ''}><summary>${esc(name)} ${count}</summary><div class="v2-stream" role="group" aria-label="${esc(name)}">${boxes.join('')}</div></details>`
}

function caseFiles(
  view: DeliveryView,
  [caseId, items]: [string, DeliveryAttachment[]],
  proofs: Proof[],
  chosen: Chosen,
) {
  const found = view.cases.find((item) => item.id === caseId)
  const failed = found?.status === 'failed'
  const own = proofs.filter((proof) => proof.caseId === caseId)
  // A file is either recorded media of the proof or data written from it, named after its ID.
  const ownerOf = ({ id }: DeliveryAttachment) =>
    own.find((proof) => id.startsWith(proof.id) || proof.media.some((media) => media.id === id))
  const executions = [...Map.groupBy(items, ownerOf)].map(([proof, files], at) =>
    executionFiles(
      view,
      {
        id: proof?.id ?? caseId,
        name: proof ? `${executionName(proof, found?.status)} · ${proof.agent}` : 'Outros arquivos',
        items: files,
        open: failed && at === 0,
      },
      chosen,
    ),
  )
  const title = [caseId, found?.title].filter(Boolean).join(' · ')
  const mark = found ? ` ${caseMark(found.status, false)}` : ''
  return `<fieldset${failed ? ' data-failed' : ''}><legend>${esc(title)}${mark}</legend>${executions.join('')}</fieldset>`
}

/** Every file that may go along. Only the first execution of a failure starts open. */
export function filesBlock(view: DeliveryView, proofs: Proof[], chosen: Chosen) {
  const cases = [...Map.groupBy(view.attachments, (item) => item.caseId)]
  const failed = new Set(
    view.cases.filter((item) => item.status === 'failed').map((item) => item.id),
  )
  const every = (label: string, value: string) =>
    `<button type="button" class="v2-link" data-check="${value}">${label}</button>`
  const buttons = [
    cases.some(([caseId]) => failed.has(caseId)) ? every('Só as falhas', 'failed') : '',
    every('Marcar todos', 'all'),
    every('Desmarcar todos', 'none'),
  ]
  return block(
    {
      id: 'files',
      icon: 'paperclip',
      title: 'Anexos',
      asideHtml: cases.length ? `<span class="v2-row">${buttons.join('')}</span>` : '',
    },
    cases.length
      ? cases.map((item) => caseFiles(view, item, proofs, chosen)).join('')
      : '<p>Nenhum arquivo foi gravado nesta investigação.</p>',
  )
}

/** Total and quantity of each type, beside the buttons that save and export. */
export function chosenSummary({ attachments }: DeliveryView, chosen: Chosen) {
  const kinds = groups.flatMap(({ id, one, many }) => {
    const own = attachments.filter((item) => groupOf(item) === id)
    if (!own.length) return []
    const text = plural(markedIn(own, chosen), one, many)
    return `<span data-total="${id}" data-one="${one}" data-many="${many}">${text}</span>`
  })
  const total = plural(markedIn(attachments, chosen), 'anexo marcado', 'anexos marcados')
  const detail = kinds.length ? `<br><small>${kinds.join(' · ')}</small>` : ''
  return `<p role="status"><strong id="chosen">${total}</strong>${detail}</p>`
}
