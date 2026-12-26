/** What the person does after the conclusion: one main action and the others beside it. */
import { esc, lucide, v2Form, v2Link } from '../design/components.js'
import { disclosure } from '../design/v2-detail.js'
import { listAddress, placedHref, placeOf } from '../list-place.js'
import type { AttemptView, Publication } from '../missions/model.js'
import { everyCase } from './case-shared.js'
import { canRaise, type MissionProps } from './mission-shared.js'

const publicationWords = {
  draft: 'O relato para o chamado está em rascunho. Nada foi enviado.',
  sending: 'O envio do relato está em andamento.',
  uncertain: 'O envio ficou sem resposta. Confira o destino antes de reenviar.',
  confirmed: 'O relato foi enviado na simulação.',
} as const

function reportHtml({ state, text }: Publication) {
  const copy = `<button type="button" class="v2-btn v2-outline v2-compact" data-copy="draft">${lucide('copy', 16)}Copiar relato</button>`
  const whole = `<p id="draft" class="v2-literal">${esc(text)}</p>${copy}`
  return `<p>${publicationWords[state]}</p>${disclosure({ id: 'report-text', label: 'Ver texto do relato', kind: 'more' }, whole)}`
}

function adviceText({ outcome, readAt }: AttemptView) {
  if (outcome === 'unknown')
    return 'Veja o que faltou para concluir e decida se vale investigar de novo.'
  return readAt ? 'Você já revisou este resultado.' : 'Confira o resultado e marque como revisado.'
}

function reviewForm({ key }: MissionProps, attempt: AttemptView, isMain: boolean) {
  if (attempt.readAt) return ''
  return v2Form({
    csrf: key,
    op: 'mission-reviewed',
    id: attempt.id,
    label: 'Marcar como revisado',
    icon: 'check',
    kind: isMain ? 'primary' : 'outline',
  })
}

function otherActions({ desk, params }: MissionProps, attempt: AttemptView) {
  const { id, kind, outcome } = attempt
  const link = (address: string, label: string) => v2Link({ href: address, label, kind: 'link' })
  return [
    outcome === 'unknown' && everyCase(attempt).some(({ status }) => status === 'unknown')
      ? link(
          placedHref(params, 'mission', { id, cases: 'open' }) + '#plan',
          'Ver casos sem conclusão',
        )
      : '',
    kind === 'retest'
      ? link(placedHref(params, 'mission-retest', { id }), 'Comparar com a tentativa original')
      : '',
    canRaise(desk, attempt)
      ? link(placedHref(params, 'mission-raise', { id }), 'Pedir revisão de outro agente')
      : '',
    link(listAddress('tickets', placeOf(params)), 'Voltar às investigações'),
  ].join('')
}

/** One main action, chosen from what is still pending. */
export function nextStep(props: MissionProps, attempt: AttemptView) {
  const report = props.desk.publication(attempt.id, 'report')
  const isMain = !report || report.state === 'confirmed'
  const send = report
    ? v2Link({
        href: placedHref(props.params, 'mission-report', { id: attempt.id }),
        label: report.state === 'draft' ? 'Revisar e enviar' : 'Continuar',
        icon: 'arrow-right',
        kind: isMain ? 'outline' : 'primary',
      })
    : ''
  const text = report ? reportHtml(report) : `<p>${adviceText(attempt)}</p>`
  return `<section class="v2-next" aria-label="Próximo passo"><h3>Próximo passo</h3>${text}<div class="v2-row">${send}${reviewForm(props, attempt, isMain)}</div><div class="v2-row v2-next-more">${otherActions(props, attempt)}</div></section>`
}
