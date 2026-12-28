/** Atualizações do mapa: what changed, the update in progress, the open decisions and the history. */
import { readingMark } from '../coverage/match-rules.js'
import { type Decision, type Entry, idOf } from '../coverage/model.js'
import { updateSteps } from '../coverage/update-job.js'
import { backLink, esc, href, lucide, mark, v2Link } from '../design/components.js'
import { plural, when } from '../format.js'
import {
  callout,
  caseHref,
  type CoverageProps,
  covRow,
  factBlock,
  group,
  heading,
  list,
  mapForm,
  more,
  text,
  versionBanner,
} from './coverage-parts.js'

const form = (
  props: CoverageProps,
  look: Omit<Parameters<typeof mapForm>[1], 'id'> & { id?: string },
) => mapForm(props, { id: '', ...look })

const kinds = {
  rules: 'Regra ou documento',
  code: 'Código do produto',
  tests: 'Teste automatizado',
}
const verbs = { changed: 'Alterado', added: 'Novo', removed: 'Retirado' }

/** What each button does, before the person clicks. */
function whatHappens({ coverage }: CoverageProps) {
  const agent = coverage.allowed
    ? '<p><b>Atualizar mapa com IA</b> faz o cálculo e depois pede a leitura a um agente deste computador. Ele recebe só os documentos e o código de tela que mudaram, os casos já conhecidos e os títulos dos testes. O contrato, a Biblioteca e os chamados não são enviados.</p>'
    : '<p>A IA está desligada neste computador. O mapa funciona sem ela.</p>'
  return more(
    'coverage-how',
    'circle-help',
    'O que acontece ao atualizar?',
    `<p><b>Atualizar sem IA</b> lê as fontes de novo e recalcula telas, operações, casos e testes.</p>${agent}<p>Uma regra confirmada nunca muda sozinha. Se a fonte disser outra coisa, a decisão é sua. Se a atualização falhar, o mapa anterior continua valendo.</p>`,
  )
}

/** Update buttons with the choice of the agent. */
function actions(props: CoverageProps) {
  const plain = form(props, {
    ...{ op: 'coverage-refresh', label: 'Atualizar sem IA', icon: 'refresh-cw' },
    kind: props.coverage.allowed ? 'outline' : 'primary',
  })
  if (!props.coverage.allowed) return `<div class="v2-cov-actions">${plain}</div>`
  const client =
    '<label class="v2-cov-field"><span>Assistente</span><select name="client"><option value="claude">Claude</option><option value="codex">Codex</option></select></label>'
  const agent = form(props, {
    ...{ op: 'coverage-update', label: 'Atualizar mapa com IA', icon: 'bot', kind: 'primary' },
    bodyHtml: client,
  })
  return `<div class="v2-cov-actions v2-cov-agent">${agent}${plain}</div>`
}

function running(props: CoverageProps) {
  const now = props.map.update?.step ?? 0
  const state = (step: number) => {
    if (step < now) return mark('pass', 'circle-check', 'Concluído')
    return step === now ? mark('run', 'loader-circle', 'Agora') : mark('idle', 'clock', 'A seguir')
  }
  const steps = updateSteps.map(
    (step, index) => `<li><span>${esc(step)}</span>${state(index)}</li>`,
  )
  const cancel = form(props, { op: 'coverage-cancel', label: 'Cancelar atualização', icon: 'x' })
  return `<section class="v2-cov-group" aria-label="Atualização em andamento"><h2 role="status">Atualizando mapa…</h2><p>Você pode sair desta página. O mapa anterior continua disponível até o fim.</p><ol class="v2-cov-list v2-cov-progress">${steps.join('')}</ol><div class="v2-cov-actions">${cancel}</div></section>`
}

function problems(props: CoverageProps) {
  const { coverage, map } = props
  const { update } = map
  const parts: string[] = []
  if (coverage.problem) {
    const retry = form(props, {
      op: 'coverage-check',
      label: 'Tentar novamente',
      icon: 'refresh-cw',
    })
    parts.push(
      callout({
        ...{ icon: 'triangle-alert', warn: true, actionHtml: retry },
        html: `<b>Falha ao conferir as fontes.</b><p>${esc(coverage.problem)} A última leitura foi preservada.</p>`,
      }),
    )
  }
  if (update && ['failed', 'cancelled', 'interrupted'].includes(update.status))
    parts.push(
      callout({
        ...{ icon: 'triangle-alert', warn: true },
        html: `<b>A última atualização não terminou.</b><p>${esc(update.problem)}</p>`,
      }),
    )
  return parts.join('')
}

/** What is known about a change. Each line says whether the reading or an agent wrote it. */
export function findingBlock(finding: string) {
  if (!finding) return ''
  const signed = finding.startsWith(readingMark) ? finding : `IA: ${finding}`
  return factBlock('file-search', 'O que foi encontrado', signed.split('\n').map(text).join(''))
}

function decisionCard(props: CoverageProps, item: Decision) {
  const removed = item.kind === 'removed'
  const place = item.line ? `${item.file}, linha ${item.line}` : item.file
  const affected = props.map.cases.filter((entry) => entry.rule === item.rule)
  const proposal = removed ? 'A fonte não traz mais esta regra.' : item.proposal
  const finding = findingBlock(item.finding)
  const cases = affected.length
    ? more(
        `decision-${item.id}`,
        'list-checks',
        plural(affected.length, 'caso afetado', 'casos afetados'),
        list(
          affected.map((entry) =>
            covRow({ href: caseHref(entry.id), title: entry.title, detail: entry.expected }),
          ),
        ),
      )
    : ''
  const decide = (label: string, accepted: string, kind: 'primary' | 'outline') =>
    form(props, {
      ...{ op: 'coverage-decide', id: item.id, label, kind, fields: { accepted } },
      name: `${label}: ${item.current.slice(0, 120)}`,
    })
  return `<article class="v2-cov-decision"><div class="v2-cov-versus"><div><h3>Regra vigente</h3><p>${esc(item.current)}</p></div><div><h3>${removed ? 'Regra retirada' : 'Nova proposta'}</h3><p>${esc(proposal)}</p></div></div><p class="v2-fine">${esc(place)}</p>${finding}${cases}<div class="v2-cov-actions">${decide('Manter regra vigente', '', 'outline')}${decide(removed ? 'Retirar do mapa' : 'Usar nova regra', '1', 'primary')}</div></article>`
}

function decisions(props: CoverageProps) {
  const { pending } = props.coverage
  if (!pending.length) return ''
  const batch = idOf('batch', ...pending.map((item) => item.id))
  const both = (label: string, accepted: string) =>
    form(props, {
      ...{ op: 'coverage-decide', id: 'all', label, kind: 'link', fields: { accepted, batch } },
    })
  const all =
    pending.length > 1
      ? `<div class="v2-cov-actions">${both('Usar todas as novas regras', '1')}${both('Manter todas as vigentes', '')}</div>`
      : ''
  const later = `<p class="v2-fine">Você pode decidir depois. Até lá, vale a regra vigente e o caso continua na conta.</p>`
  const cards = pending.map((item) => decisionCard(props, item)).join('')
  return group('Regras para decidir', later + all + cards, pending.length)
}

function changes(props: CoverageProps) {
  const { coverage } = props
  const found = coverage.check.changes
  if (!found.length) return ''
  const rows = found
    .slice(0, 60)
    .map(
      (item) =>
        `<div class="v2-cov-row"><span class="v2-cov-glyph">${lucide('git-compare', 20)}</span><span class="v2-cov-grow"><strong>${esc(item.title)}</strong><small>${kinds[item.group]} · ${verbs[item.kind]}</small></span></div>`,
    )
  const hidden = found.length - rows.length
  const rest =
    hidden > 0 ? `<p class="v2-fine">E mais ${plural(hidden, 'fonte', 'fontes')}.</p>` : ''
  return group(
    'Mudança detectada',
    `<p>Conferência automática, sem IA. O mapa ainda mostra a leitura anterior.</p>${list(rows)}${rest}`,
    found.length,
  )
}

/** With the sources still the same, an agent may not have read all of them yet. */
function quiet(props: CoverageProps) {
  const { coverage, map } = props
  if (coverage.check.changes.length || coverage.problem) return ''
  const again = form(props, { op: 'coverage-check', label: 'Conferir agora', kind: 'link' })
  const first = coverage.pending.length ? 'Nenhuma outra mudança' : 'Nenhuma mudança'
  const same = callout({
    icon: 'circle-check',
    html: `<b>${first} detectada.</b><p>As fontes são as mesmas da última leitura: ${esc(when(map.read).toLowerCase())}.</p>`,
    actionHtml: again,
  })
  const { unread } = coverage
  if (!coverage.allowed || !unread.length) return same
  return `${same}<p class="v2-cov-lead">A IA ainda não leu ${plural(unread.length, 'fonte', 'fontes')} deste mapa. Ela pode sugerir casos, apontar dúvidas e encontrar testes parecidos.</p>`
}

function entry({ map }: CoverageProps, item: Entry, index: number) {
  const words = {
    kept: 'Regra vigente mantida',
    accepted: 'Nova regra aceita',
    pending: 'Pendente',
  }
  const own = map.decisions.filter((decision) => item.decisions.includes(decision.id))
  const answers = own
    .map(
      (decision) =>
        `<li><b>${words[decision.status]}</b>: ${esc(decision.status === 'accepted' ? decision.proposal || 'Regra retirada' : decision.current)}</li>`,
    )
    .join('')
  const decided = own.length ? `<p><b>Decisão do QA</b></p><ul>${answers}</ul>` : ''
  return more(
    `history-${index}`,
    'history',
    `${item.title} · ${when(item.at)}`,
    `<p>${esc(item.summary)}</p><p>${esc(item.impact)}</p><p class="v2-fine">Feito por: ${esc(item.by)}</p>${decided}`,
  )
}

/** Atualizações do mapa. */
export function coverageChanges(props: CoverageProps) {
  const { coverage, map } = props
  const watch = v2Link({
    ...{ href: href('coverage-watch'), label: 'Configurar avisos', icon: 'bell' },
  })
  const head =
    backLink(href('coverage'), 'Mapa de cobertura') +
    heading('Atualizações do mapa', `Versão ${map.version}`, watch)
  const history = group(
    'Histórico de atualizações',
    `<div class="v2-cov-list v2-cov-history">${map.history.map((item, index) => entry(props, item, index)).join('')}</div>`,
  )
  const body = coverage.update.running
    ? running(props)
    : problems(props) +
      decisions(props) +
      changes(props) +
      quiet(props) +
      actions(props) +
      whatHappens(props)
  return `<div class="v2-cov v2-cov-reader">${head}${versionBanner(props)}${body}${history}</div>`
}
