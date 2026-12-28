/** Local check of a real ticket: the exact plan, its gaps and the confirmation that runs it. */
import { esc, href, notice, statusMark, statusOf, v2Form, v2Link } from '../design/components.js'
import { toggle } from '../design/proof.js'
import { disclosure } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import { consentOf } from '../zoho/queue-consent.js'
import { type CheckPlan, planOf, type Readiness } from '../zoho/queue-plan.js'
import type { Props } from './props.js'

const list = (items: readonly string[]) =>
  `<ul>${items.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`

/** Whether a run answers the plan as it is now, in either of the two ways to run it. */
function isCurrent(space: Props['space'], run: string, plan: CheckPlan) {
  if (space.journal.matches(run, plan.confirmation)) return true
  const consent = consentOf(space, plan)
  return consent.state === 'ready' && space.journal.matches(run, consent.confirmation)
}

/** Newest run of this ticket. A result of another plan never stands for the current one. */
function latest({ space, id }: Props, ready: Readiness) {
  const run = space.journal.recent().find((record) => record.item === id)
  if (!run) return ''
  const current = ready.state === 'ready' && isCurrent(space, run.id, ready.plan)
  const status = statusMark(statusOf('run', space.status(run.id, run.state)))
  const old = current
    ? ''
    : '<p class="v2-fine">O registro é anterior ao estado atual do chamado ou da autorização.</p>'
  const link = v2Link({
    href: href('flow', { id: run.id }),
    label: 'Abrir registro',
    icon: 'scroll-text',
    kind: 'link',
  })
  return `<h3>Última verificação</h3><div class="v2-row">${status}<small>${esc(when(run.time))}</small></div>${old}${link}`
}

function planDetails({ grant, gaps }: CheckPlan) {
  const { base, version, criteria, checks } = grant
  const row = (name: string, text: string) =>
    `<li><strong>${esc(name)}</strong><small>${esc(text)}</small></li>`
  const reads = ({ path, field, expected }: typeof version) =>
    `GET ${path}, campo ${field}, esperado ${expected}`
  const rows = [
    row('Laboratório', base),
    row('Versão autorizada', reads(version)),
    ...checks.map((check) => row(check.name, reads(check))),
  ]
  return `<h3>Plano autorizado</h3><ul class="v2-qa-files">${rows.join('')}</ul><h3>Critérios declarados</h3>${list(criteria)}<h3>O que fica sem resposta</h3>${list(gaps)}`
}

function confirmation({ space, key, id }: Props, plan: CheckPlan) {
  return v2Form({
    csrf: key,
    op: 'zoho-verify',
    id: space.product?.id ?? '',
    fields: { ticket: id, confirmation: plan.confirmation },
    bodyHtml: toggle({
      name: 'confirmed',
      label: 'Conferi o plano e o laboratório',
      text: 'Antes de executar, a AXIOM relê o chamado no Zoho. Depois lê cada campo duas vezes no laboratório. O resultado fica neste computador: nada é gravado no Zoho nem enviado a uma IA.',
      on: false,
    }),
    label: `Executar ${plural(plan.grant.checks.length, 'verificação', 'verificações')}`,
    icon: 'flask-conical',
    kind: 'primary',
  })
}

/** Separate way to run the plan, with everything that would leave this computer. */
function assistance({ space, key, id }: Props, plan: CheckPlan) {
  const consent = consentOf(space, plan)
  if (consent.state === 'absent') return ''
  if (consent.state === 'blocked')
    return notice('warn', consent.reason, { lead: 'Investigação com IA indisponível.' })
  const { request, limit } = consent.assistant
  const total = plural(plan.grant.checks.length, 'verificação', 'verificações')
  const sent = [
    `Pedido: ${request}`,
    'Critérios declarados acima',
    `Nome e valor esperado de ${total} do plano`,
    'Valores lidos no laboratório e o resultado de cada leitura escolhida',
  ]
  const form = v2Form({
    csrf: key,
    op: 'zoho-investigate',
    id: space.product?.id ?? '',
    fields: { ticket: id, confirmation: consent.confirmation },
    bodyHtml: toggle({
      name: 'sending',
      label: 'Autorizo enviar estes dados ao Claude',
      text: 'Confirmo que são sintéticos e sem dados de cliente. O envio vai à Anthropic pelo Claude Code e pode consumir cota ou gerar custo.',
      on: false,
    }),
    label: 'Investigar com IA',
    icon: 'bot',
    kind: 'outline',
  })
  return `<h3>Investigar com IA</h3><p>O Claude escolhe até ${limit} de ${total} e explica o resultado. A AXIOM faz as leituras.</p><h4>O que será enviado</h4>${list(sent)}<p class="v2-fine">Não são enviados: textos e código do Zoho, imagens, endereço, caminhos, campos técnicos e versão do laboratório.</p>${form}`
}

/** What can be run now, or exactly why nothing can. */
function action(props: Props, ready: Readiness) {
  if (ready.state === 'blocked') {
    const sample = ready.sample
      ? disclosure(
          { id: 'modelo-autorizacao', label: 'Modelo da autorização', kind: 'raw' },
          `<p class="v2-fine">Preencha os textos vazios. A tela não grava este arquivo.</p><pre>${esc(ready.sample)}</pre>`,
        )
      : ''
    return notice('warn', ready.reason, { lead: 'Verificação indisponível.' }) + sample
  }
  const { plan } = ready
  const { active } = props.space
  if (!active) return planDetails(plan) + confirmation(props, plan) + assistance(props, plan)
  const follow = { href: href('flow', { id: active.id }), label: 'Acompanhar execução em curso' }
  return planDetails(ready.plan) + v2Link({ ...follow, icon: 'loader-circle', kind: 'outline' })
}

/** Section of the ticket page. Drawing it reads the local authorization and runs nothing. */
export function ticketCheck(props: Props) {
  const ready = planOf(props.space, props.id)
  return action(props, ready) + latest(props, ready)
}
