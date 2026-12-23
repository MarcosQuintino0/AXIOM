import {
  COVERAGE_STATES,
  type CoverageCounts,
  type CoverageItem,
  type CoverageKind,
  type CoverageProof,
  type CoverageView,
} from '../coverage/model.js'
import { chip, endpoint, esc, facts, fold, list, plural, section } from './html.js'
import { label } from './labels.js'
import type { ApiMap } from './model.js'

/** Items shown per group. The rest is counted on the page and complete in the JSON. */
const SHOWN = 200

const KINDS: Record<CoverageKind, string> = { field: 'Campos', access: 'Decisões de acesso' }

const stateChip = (state: CoverageItem['state'], total?: number) =>
  chip('coverageState', state, total)

function chips(items: CoverageItem[]) {
  return COVERAGE_STATES.flatMap((state) => {
    const total = items.filter((item) => item.state === state).length
    return total ? [stateChip(state, total)] : []
  }).join(' ')
}

function countText(counts: CoverageCounts | null, one: string, many: string) {
  if (!counts) return 'não informado'
  if (!counts.total) return 'nenhum item no plano informado'
  const waiting = counts.undecided + counts.conflict
  return (
    `${counts.proven} de ${plural(counts.total, one, many)} com prova · ` +
    `${plural(counts.unlinked, 'só declarado', 'só declarados')} · ${waiting} sem decisão ou em conflito`
  )
}

function attempts({ attempts: judged }: CoverageProof) {
  if (!judged.length) return 'nenhuma tentativa avaliada'
  return judged
    .map(
      ({ run, repeat, retry, state }) =>
        `run ${esc(run)}, repetição ${repeat}, nova tentativa ${retry}: ${esc(label('proof', state))}`,
    )
    .join('; ')
}

/** Link, comparison and attempts in one line, without any expected or observed value. */
function path(proof: CoverageProof) {
  const part = proof.proves ? `${esc(label('accessProof', proof.proves))}: ` : ''
  const comparison = proof.comparison ? esc(proof.comparison) : 'requisito não encontrado'
  return `${part}requisito <strong>${esc(proof.requirement)}</strong> → ${comparison} → ${attempts(proof)}`
}

function aspectText(entry: CoverageItem) {
  const { aspect } = entry
  if (!aspect) return ''
  if (entry.kind === 'access') return label('accessProof', aspect)
  const phrase = label('fieldPlan', aspect)
  if (phrase !== aspect) return phrase
  return aspect
    .split(' · ')
    .map((part) => label('fieldPlan', part.replace(/^(?:member|pending)-(\d+)$/u, '$1')))
    .join(' · ')
}

function item(entry: CoverageItem) {
  const aspect = aspectText(entry)
  const parts = entry.subject.split(' · ')
  const subject = parts
    .map((part, i) =>
      (entry.kind === 'access' ? i > 0 : i === 0) ? label('fieldPlan', part) : part,
    )
    .join(' · ')
  const missing = entry.missing.map((part) => label('accessProof', part))
  return (
    `${stateChip(entry.state)} <strong>${esc(subject)}</strong>` +
    `${aspect ? ` · ${esc(aspect)}` : ''}${entry.mandatory ? '' : ' <span class="muted">(opcional)</span>'}` +
    `<br><code class="muted">${esc(entry.id)}</code>` +
    (missing.length
      ? `<br><span class="muted">Falta provar: ${esc(missing.join(', '))}</span>`
      : '') +
    (entry.proofs.length ? list(entry.proofs.map(path), '', 'attempts') : '')
  )
}

function group(items: CoverageItem[], kind: CoverageKind) {
  const own = items.filter((entry) => entry.kind === kind)
  if (!own.length) return ''
  const hidden = own.length - SHOWN
  return (
    `<h4>${KINDS[kind]} <span class="tally">${chips(own)}</span></h4>` +
    list(own.slice(0, SHOWN).map(item), '') +
    (hidden > 0
      ? `<p class="more">${plural(hidden, 'outro item está', 'outros itens estão')} em mapa-api.json.</p>`
      : '')
  )
}

function operations({ items }: CoverageView) {
  const groups = Map.groupBy(items, (entry) => entry.endpoint ?? entry.operation)
  return [...groups]
    .map(([name, own]) =>
      fold(
        `${name === '_plan' ? 'Dúvidas gerais do plano' : endpoint(name)} <span class="tally">${chips(own)}</span>`,
        group(own, 'field') + group(own, 'access'),
        'coverage',
      ),
    )
    .join('')
}

function combinationText({ combinations }: CoverageView) {
  if (!combinations.length) return 'nenhuma no plano'
  return combinations
    .map(
      ({ operation, cases, uncovered }) =>
        `${esc(operation)}: ${plural(cases, 'caso planejado', 'casos planejados')}, ` +
        `${plural(uncovered, 'par sem cobertura', 'pares sem cobertura')}`,
    )
    .join('; ')
}

function planNotes(view: CoverageView): [string, string][] {
  const { blockers, dropped, unknownLinks } = view
  const notes: [string, string][] = [
    ['Combinações planejadas, sem ligação com prova', combinationText(view)],
  ]
  if (view.accessQuestions)
    notes.push(['Dúvidas sobre proteção CSRF', String(view.accessQuestions)])
  if (dropped) notes.push(['Cortados pelo orçamento', String(dropped)])
  if (blockers.fields + blockers.access) {
    const text = `${blockers.fields} de campos · ${blockers.access} de acesso`
    notes.push(['Bloqueios nos planos', text])
  }
  if (unknownLinks.length) {
    const ids = unknownLinks.map(({ id }) => id).join(', ')
    notes.push(['Ligações com item inexistente', esc(ids)])
  }
  return notes
}

function presenceText({ summary: { presence } }: ApiMap) {
  return (
    `${presence.confirmed} confirmadas em contrato · ${presence.candidate} candidatas por pista · ` +
    `${presence.unknown} desconhecidas no inventário`
  )
}

/** Operations by certainty, then fields and access cases with declared and proven kept apart. */
export function renderCoverage(map: ApiMap) {
  const { coverage } = map
  const summary = facts([
    ['Operações', presenceText(map)],
    ['Campos', countText(coverage?.counts.fields ?? null, 'candidato', 'candidatos')],
    ['Acesso', countText(coverage?.counts.access ?? null, 'caso', 'casos')],
    ...(coverage ? planNotes(coverage) : []),
  ])
  const body = coverage
    ? operations(coverage) || '<p class="empty">Os planos informados não têm itens.</p>'
    : '<p class="empty">Cobertura por campo e por acesso não informada. Isso não significa zero.</p>'
  return section(
    'campos-acesso',
    'Campos e decisões de acesso',
    summary + body,
    'Um item só aparece como provado quando a ligação é atual e a comparação exigida foi confirmada em todas as tentativas. A ligação é uma declaração e precisa de revisão.',
  )
}
