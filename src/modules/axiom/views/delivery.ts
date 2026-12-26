/** Review of the delivery: text, files, downloads and local proposals. Nothing is sent. */
import {
  backLink,
  blockTitle,
  crumbLink,
  esc,
  href,
  lucide,
  type LucideName,
  mark,
  notice,
  pageTitle,
  textArea,
  type Tone,
  trail,
  v2Form,
  v2Link,
} from '../design/components.js'
import { block, disclosure, line } from '../design/v2-detail.js'
import type { AttemptView } from '../missions/model.js'
import {
  type DeliveryDesk,
  type DeliveryFormat,
  type DeliveryView,
  deliveryView,
  type Proposal,
  proposalOptions,
  proposalsOf,
  type RetestComparison,
  retestComparison,
} from '../proofs/delivery.js'
import { chosenSummary, filesBlock } from './delivery-files.js'
import { caseMark } from './mission-plan.js'
import { missionHref, type MissionProps, unavailable } from './mission-shared.js'
import { deliveryHref, proofHref, vaultOf } from './proof-shared.js'
import { hidden, typed } from './setup-parts.js'

const formats: Record<DeliveryFormat, string> = {
  pdf: 'PDF',
  zip: 'pacote técnico',
  word: 'documento Word',
  summary: 'resumo em texto',
}
const isFormat = (value: string | null): value is DeliveryFormat =>
  value !== null && Object.hasOwn(formats, value)

/** Address of an export. The digest ties it to what the person has on the screen. */
const fileHref = (view: DeliveryView, format: DeliveryFormat) =>
  href('delivery-file', { id: view.attempt, format, digest: view.digest })

/** After saving, the page starts the download alone and keeps a link in case it does not start. */
function download(view: DeliveryView, asked: string | null) {
  if (!isFormat(asked) || view.blockers.length) return ''
  const address = fileHref(view, asked)
  return `<meta http-equiv="refresh" content="0;url=./${esc(address)}">${notice(
    'run',
    'O download começa sozinho. O arquivo leva só o texto e os anexos salvos.',
    {
      lead: `Preparando ${formats[asked]}.`,
      actionHtml: v2Link({
        href: address,
        label: 'Baixar agora',
        icon: 'arrow-down-to-line',
        kind: 'link',
      }),
    },
  )}`
}

function warnings(props: MissionProps, view: DeliveryView) {
  const items = [
    download(view, props.params.get('file')),
    ...view.blockers.map((text) => notice('warn', text, { lead: 'Ainda não dá para exportar.' })),
    view.outdated &&
      notice('warn', 'Confira o texto antes de exportar.', {
        lead: 'A evidência mudou depois da sua última edição.',
      }),
  ].filter(Boolean)
  return items.length ? `<div class="v2-notices">${items.join('')}</div>` : ''
}

const save = (value: DeliveryFormat | '', label: string, icon: LucideName, look: string) =>
  `<button type="submit" name="format" value="${value}" class="v2-btn v2-${look}">${lucide(icon, 16)}${label}</button>`

/** Only a saved text went through the protection, so nothing else may be copied. */
function copyNote(view: DeliveryView, refused: boolean) {
  if (refused) return 'Corrija e salve o texto antes de copiar.'
  if (view.blockers.length) return 'O texto só pode ser copiado quando a entrega puder sair.'
  return view.outdated ? 'Confira e salve o texto antes de copiar.' : ''
}

/** One form: every button first saves the text and the selection that are on the screen. */
function editor(props: MissionProps, view: DeliveryView) {
  const kept = typed(props, 'mission-delivery-save')
  const why = copyNote(view, kept !== undefined)
  const chosen = new Set(
    kept?.getAll('attachments') ??
      view.attachments.filter((item) => item.selected).map((item) => item.id),
  )
  const text = block(
    {
      id: 'text',
      icon: 'clipboard-list',
      title: 'Resumo para a validação',
      asideHtml: `<button type="button" class="v2-btn v2-outline v2-compact" data-copy="delivery-text" data-saved="${why ? 'no" disabled' : 'yes"'} data-source="${esc(deliveryHref(view.attempt))}" aria-describedby="copy-note">${lucide('copy', 16)}Copiar texto</button>`,
    },
    '<p class="v2-quiet">Compare a conclusão com o que o chamado relata antes de compartilhar.</p>' +
      `<p class="v2-quiet" id="copy-note" role="status">${why}</p>` +
      textArea({
        id: 'delivery-text',
        name: 'text',
        label: 'Texto que vai no relatório',
        value: kept?.get('text') ?? view.text,
        rows: 16,
        maxLength: 20_000,
      }),
  )
  const exports = view.blockers.length
    ? ''
    : save('summary', 'Baixar texto', 'scroll-text', 'outline') +
      save('zip', 'Baixar pacote técnico', 'package', 'outline') +
      save('word', 'Baixar Word', 'file-text', 'outline') +
      save('pdf', 'Baixar PDF', 'arrow-down-to-line', 'primary')
  const send = `<div class="v2-send">${chosenSummary(view, chosen)}${save('', 'Salvar', 'check', 'outline')}${exports}</div>`
  const fields = [
    hidden('csrf', props.key),
    hidden('op', 'mission-delivery-save'),
    hidden('id', view.attempt),
    hidden('digest', view.digest),
  ]
  return `<form method="post" action="./" class="v2-stream v2-delivery"${kept ? ' data-unsaved' : ''}>${fields.join('')}${text}${filesBlock(view, vaultOf(props)?.of(view.attempt) ?? [], chosen)}${send}</form>`
}

function reset(props: MissionProps, view: DeliveryView) {
  if (!view.edited) return ''
  const form = v2Form({
    csrf: props.key,
    op: 'mission-delivery-reset',
    id: view.attempt,
    label: 'Voltar ao texto automático',
    icon: 'rotate-ccw',
    fields: { digest: view.digest },
  })
  return disclosure(
    { id: 'reset', label: 'Descartar a minha edição', kind: 'more' },
    `<p>O texto e a seleção salvos serão trocados pelos preparados a partir das provas.</p>${form}`,
  )
}

/** What the evidence proves and, also when everything passed, what it does not. */
function proved(view: DeliveryView) {
  const list = (items: string[]) =>
    `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
  const cases = view.cases.map((item) =>
    line({
      title: `${item.id} · ${item.title}`,
      lines: [
        { text: item.result },
        ...(item.additional ? [{ text: 'Achado além do que o chamado pediu' }] : []),
      ],
      markHtml: caseMark(item.status, false),
      href: proofHref(view.attempt, item.id),
    }),
  )
  return block(
    { id: 'proved', icon: 'shield-check', title: 'O que as provas mostram' },
    `<p>${esc(view.headline)}</p>`,
    ...cases,
    view.coverage.length ? `<h3>Coberto</h3>${list(view.coverage)}` : '',
    view.limits.length ? `<h3>Fora da conclusão</h3>${list(view.limits)}` : '',
  )
}

const verdicts: Record<RetestComparison['cases'][number]['verdict'], [Tone, LucideName, string]> = {
  fixed: ['pass', 'circle-check', 'Corrigido'],
  kept: ['pass', 'circle-check', 'Continua certo'],
  'still-failing': ['fail', 'circle-x', 'Ainda falha'],
  regressed: ['fail', 'circle-x', 'Passou a falhar'],
  'not-comparable': ['warn', 'circle-help', 'Sem comparação'],
}

function retest(desk: DeliveryDesk, attempt: AttemptView) {
  const compared = attempt.kind === 'retest' ? retestComparison(desk, attempt.id) : undefined
  if (!compared) return ''
  return block(
    {
      id: 'retest',
      icon: 'git-compare',
      title: `Da versão ${compared.from} para a ${compared.to}`,
    },
    `<p>${esc(compared.summary)}</p>`,
    ...compared.cases.map((item) =>
      line({
        title: `${item.caseId} · ${item.title}`,
        lines: [
          { text: `Antes · ${item.before}` },
          { text: `Agora · ${item.after}` },
          ...(item.reason ? [{ text: item.reason }] : []),
          { text: `Abre a prova de ${item.proof.caseId} na versão ${item.proof.version}` },
        ],
        markHtml: mark(...verdicts[item.verdict]),
        href: proofHref(item.proof.attempt, item.proof.caseId),
      }),
    ),
  )
}

const proposalMarks: Record<Proposal['state'], [Tone, LucideName, string]> = {
  pending: ['warn', 'eye', 'Aguarda você'],
  accepted: ['pass', 'check-check', 'Aceita'],
  rejected: ['idle', 'minus', 'Recusada'],
}
const proposalNames = {
  regression: 'Teste permanente',
  library: 'Atualização da Biblioteca',
} as const

const exportLink = ({ attempt, id }: Proposal) =>
  v2Link({
    href: href('delivery-file', { id: attempt, proposal: id }),
    label: 'Baixar proposta',
    icon: 'arrow-down-to-line',
    kind: 'link',
  })

function runsOf({ runs }: Proposal) {
  return runs
    .map((run) =>
      line({
        title: `Versão ${run.version}`,
        lines: [
          { text: `Esperado · ${run.expected}` },
          { text: `Obtido · ${run.observed}` },
          {
            text:
              run.wanted === 'failed'
                ? 'Nesta versão o teste precisa acusar o defeito.'
                : 'Nesta versão o teste precisa passar.',
          },
        ],
        markHtml: caseMark(run.status, false),
      }),
    )
    .join('')
}

/** A pending proposal is edited and decided in the same place. */
function decisionForm(props: MissionProps, proposal: Proposal) {
  const { id, attempt, digest, kind, blockers } = proposal
  const kept = typed(props, 'mission-proposal-review')
  const text = kept?.get('proposal') === id ? kept.get('text') : undefined
  const button = (value: string, label: string, icon: LucideName) =>
    `<button type="submit" name="decision" value="${value}" class="v2-btn v2-outline v2-compact">${lucide(icon, 16)}${label}</button>`
  const fields = [
    hidden('csrf', props.key),
    hidden('op', 'mission-proposal-review'),
    hidden('id', attempt),
    hidden('proposal', id),
    hidden('digest', digest),
  ]
  const rerun =
    kind === 'regression'
      ? v2Form({
          csrf: props.key,
          op: 'mission-proposal-rerun',
          id: attempt,
          label: 'Executar em laboratório temporário',
          icon: 'play',
          compact: true,
          fields: { proposal: id },
        })
      : ''
  const accept = blockers.length ? '' : button('accepted', 'Aceitar', 'check')
  return `<form method="post" action="./"${text === undefined ? '' : ' data-unsaved'}>${fields.join('')}${textArea(
    {
      name: 'text',
      label: 'Texto da proposta',
      value: text ?? proposal.text,
      rows: 5,
      maxLength: 4000,
    },
  )}<div class="v2-row">${accept}${button('rejected', 'Recusar', 'x')}${button('', 'Salvar texto', 'pen-line')}</div></form><div class="v2-row">${rerun}${exportLink(proposal)}</div>`
}

function proposalItem(props: MissionProps, proposal: Proposal) {
  const { state, kind, caseId, title, blockers } = proposal
  const pending = state === 'pending'
  const why = pending
    ? blockers.map((text) => `<p class="v2-quiet">${esc(text)}</p>`).join('')
    : `<p class="v2-literal">${esc(proposal.text)}</p>`
  const head = blockTitle(
    kind === 'regression' ? 'flask-conical' : 'library-big',
    `${proposalNames[kind]} · ${caseId}`,
    mark(...proposalMarks[state]),
  ).replaceAll('h2>', 'h3>')
  const action = pending ? decisionForm(props, proposal) : exportLink(proposal)
  return `<div class="v2-proposal">${head}<p>${esc(title)}</p>${why}${runsOf(proposal)}${action}</div>`
}

/** Suggestions made from proved results. A person decides, and nothing is changed elsewhere. */
function proposals(props: MissionProps, desk: DeliveryDesk, attempt: string) {
  const known = proposalsOf(desk, attempt)
  const options = proposalOptions(desk, attempt)
  const create = (['regression', 'library'] as const).flatMap((kind) =>
    options[kind].map(({ caseId, title }) =>
      v2Form({
        csrf: props.key,
        op: 'mission-proposal-create',
        id: attempt,
        label: `${proposalNames[kind]} de ${caseId}`,
        icon: 'plus',
        compact: true,
        name: `Propor ${proposalNames[kind].toLowerCase()} de ${caseId}, ${title}`,
        fields: { kind, case: caseId },
      }),
    ),
  )
  if (!known.length && !create.length) return ''
  return block(
    { id: 'proposals', icon: 'bookmark', title: 'Aproveitar o que foi provado' },
    '<p>Cada proposta espera a sua decisão. Aceitar registra a decisão neste computador e não muda a Biblioteca nem os testes sozinho.</p>',
    create.length ? `<div class="v2-actions">${create.join('')}</div>` : '',
    ...known.map((item) => proposalItem(props, item)),
  )
}

/** The person frees the space of one investigation. The records stay. */
const discard = (props: MissionProps, view: DeliveryView) =>
  view.attachments.some(({ kind, available }) => available && ['image', 'video'].includes(kind))
    ? disclosure(
        { id: 'discard', label: 'Apagar vídeos e imagens desta investigação', kind: 'more' },
        `<p>Os arquivos não podem ser recuperados. Os passos, os dados e o resultado continuam.</p>${v2Form(
          {
            csrf: props.key,
            op: 'proof-discard',
            id: view.attempt,
            label: 'Apagar os arquivos',
            icon: 'trash-2',
          },
        )}`,
      )
    : ''

/** Everything a person needs to hand the result over, in one page. */
export function missionDelivery(props: MissionProps) {
  const { desk } = props.space.options
  const attempt = desk?.attempt(props.id)
  const view = desk?.proofs && attempt && deliveryView(desk, attempt.id)
  if (!desk || !attempt || !view)
    return unavailable('Entrega indisponível', 'missions', 'Investigações')
  const links = trail(
    backLink(missionHref(attempt.id), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
  )
  const title = pageTitle({
    title: 'Revisar entrega',
    subtitle: `${view.title} · Versão ${view.version} · Nada é enviado por esta página`,
  })
  const rest = [
    proved(view),
    retest(desk, attempt),
    proposals(props, desk, attempt.id),
    `<div class="v2-foot">${reset(props, view)}${discard(props, view)}</div>`,
  ]
  return `<div class="v2-wide">${links}${title}${warnings(props, view)}${editor(props, view)}<div class="v2-stream v2-more">${rest.join('')}</div></div>`
}

/** Address of the page after saving, which starts the chosen download. */
export const deliveryPage = (id: string, format: DeliveryFormat | '') =>
  format ? `${deliveryHref(id)}&file=${format}` : deliveryHref(id)
