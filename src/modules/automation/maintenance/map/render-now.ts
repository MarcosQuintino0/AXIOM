import type { MaintenanceFinding } from '../model.js'
import type { ChangeState } from '../reports.js'
import { comparisonConcerns } from './concerns.js'
import { endpoint, esc, list, plural, section } from './html.js'
import { label } from './labels.js'
import type { ApiMap, GapKind } from './model.js'
import { nameOf, requirementsOf, tally } from './render-scope.js'

const TOP = 3

/** Changes of proof that ask for a decision, worst first. */
export const ACTIONABLE: ChangeState[] = ['lost', 'weakened', 'changed', 'review']

interface Panel {
  tone: 'bad' | 'gap' | 'doubt' | 'info'
  title: string
  total: number
  items: string[]
  more: string
}

/** Findings of the same kind together, so that a repeated problem takes one line. */
export function findingGroups(findings: MaintenanceFinding[]) {
  return [...Map.groupBy(findings, ({ severity, code }) => `${severity} ${code}`).values()]
}

function blockers({ findings }: ApiMap): Panel {
  const found = findings.filter(({ severity }) => severity === 'blocker')
  const items = findingGroups(found).map((group) => {
    const others = group.length - 1
    const at = [group[0]?.rule, group[0]?.requirement].filter(Boolean).join(' · ')
    return (
      esc(group[0]?.message) +
      (at ? ` <span class="muted">${esc(at)}</span>` : '') +
      (others ? ` <b>e mais ${others} do mesmo tipo</b>` : '')
    )
  })
  return {
    tone: 'bad',
    title: 'Bloqueios',
    total: found.length,
    items,
    more: '<a href="#achados">Ver os achados</a>',
  }
}

function changes({ comparison, history }: ApiMap): Panel {
  const found = ACTIONABLE.flatMap((state) =>
    (comparison?.changes ?? []).filter((change) => change.state === state),
  )
  const lost = history.filter(({ alert }) => alert === 'lost-proof')
  return {
    tone: 'doubt',
    title: 'Mudanças de prova a decidir',
    total: found.length + lost.length,
    items: [
      ...lost.map((entry) => `Regressão protegida sem prova: ${esc(entry.protects)}`),
      ...found.map(
        (change) =>
          `<strong>${esc(change.requirement)}</strong> ${esc(label('change', change.state))}: ${esc(change.detail)}`,
      ),
    ],
    more: '<a href="#comparacao">Ver a comparação</a> · <a href="#historico">Ver o histórico</a>',
  }
}

/** Operations whose requirements are failing, doubtful or without proof, worst first. */
function unproven({ operations, summary }: ApiMap): Panel {
  const { failed, doubtful, missing, 'not-executed': idle } = summary.proofs
  const ranked = operations
    .map((node) => {
      const open = requirementsOf(node).filter(({ proof }) => proof.state !== 'proven')
      const count = (state: string) => open.filter(({ proof }) => proof.state === state).length
      return { node, open, weight: [count('failed'), count('doubtful'), open.length] as const }
    })
    .filter(({ open }) => open.length)
    .sort(
      ({ weight: left }, { weight: right }) =>
        right[0] - left[0] || right[1] - left[1] || right[2] - left[2],
    )
  return {
    tone: failed ? 'bad' : 'gap',
    title: 'Requisitos com falha ou sem prova',
    total: failed + doubtful + missing + idle,
    items: ranked.map(
      ({ node, open }) =>
        `<a href="#${node.anchor}">${endpoint(nameOf(node))}</a> <span class="tally">${tally(open)}</span>`,
    ),
    more: '<a href="#operacoes">Ver as operações</a>',
  }
}

function unprotected({ operations }: ApiMap): Panel {
  const found = operations.filter((node) => !requirementsOf(node).length)
  return {
    tone: 'gap',
    title: 'Operações sem requisito de prova',
    total: found.length,
    items: found.map((node) => `<a href="#${node.anchor}">${endpoint(nameOf(node))}</a>`),
    more: '<a href="#operacoes">Ver as operações</a>',
  }
}

function gaps({ operations, summary, families }: ApiMap): Panel {
  const names = new Map(families.map(({ id, label }) => [id, label]))
  const groups = operations
    .map((node) => ({ node, missing: node.families.filter((cell) => cell.status === 'gap') }))
    .filter(({ missing }) => missing.length)
    .sort((left, right) => right.missing.length - left.missing.length)
  return {
    tone: 'gap',
    title: 'Lacunas na matriz de testes',
    total: summary.familyGaps,
    items: groups.map(({ node, missing }) => {
      const labels = missing.map(({ family }) => names.get(family) ?? family)
      return `<a href="#${node.anchor}">${endpoint(nameOf(node))}</a> · ${esc(labels.join(', '))}`
    }),
    more: '<a href="#matriz">Ver a matriz e conferir quais testes faltam</a>',
  }
}

/** Gap kinds that no other panel shows. */
const UNLISTED: GapKind[] = ['no-rule', 'no-plan', 'missing-case']

function unlisted({ gaps }: ApiMap): Panel {
  const found = gaps.filter(({ kind }) => UNLISTED.includes(kind))
  const groups = [...Map.groupBy(found, ({ anchor }) => anchor)]
  return {
    tone: 'gap',
    title: 'Lacunas de regra, plano e caso',
    total: found.length,
    items: groups.map(([anchor, items]) => {
      const kinds = items.map(({ kind }) => label('gapKind', kind))
      return `<a href="#${esc(anchor)}">${endpoint(items[0]?.operation ?? '')}</a> · ${esc(kinds.join(', '))}`
    }),
    more: '<a href="#lacunas">Ver as lacunas e o próximo passo</a>',
  }
}

function comparisons({ rounds }: ApiMap): Panel {
  const found = comparisonConcerns(rounds.comparisons)
  return {
    tone: 'doubt',
    title: 'Comparações a conferir',
    total: found.length,
    items: found.map(esc),
    more: '<a href="#rodadas">Ver a situação das rodadas</a>',
  }
}

function maintenance({ queue }: ApiMap): Panel {
  return {
    tone: 'info',
    title: 'Manutenção na fila',
    total: queue.length,
    items: queue.map(
      (item) =>
        `<b>${esc(item.position)}.</b> <strong>${esc(item.id)}</strong> ${esc(item.changes.join('; '))}`,
    ),
    more: '<a href="#fila">Ver a fila</a>',
  }
}

function card({ tone, title, total, items, more }: Panel) {
  const hidden = items.length - TOP
  const rest = hidden > 0 ? `${plural(hidden, 'outra linha', 'outras linhas')} · ` : ''
  return (
    `<article class="action ${tone}"><h3><b>${total}</b> ${esc(title)}</h3>` +
    `${items.length ? list(items.slice(0, TOP), '') : ''}<p class="more">${rest}${more}</p></article>`
  )
}

/** What asks for a decision, in order of urgency. Empty subjects are left out. */
export function renderNow(map: ApiMap) {
  const panels = [blockers, changes, unproven, unprotected, gaps, unlisted, comparisons]
    .concat(maintenance)
    .map((build) => build(map))
    .filter(({ total }) => total)
  return section(
    'agora',
    'O que fazer agora',
    panels.length ? `<div class="actions">${panels.map(card).join('')}</div>` : nothingListed(map),
  )
}

/** A map that is not complete may have its reason outside the cards, such as efficacy. */
function nothingListed({ status }: ApiMap) {
  const text =
    status === 'complete'
      ? 'Nenhum bloqueio, perda de prova, requisito em aberto ou lacuna na matriz. Consulte os achados antes de decidir.'
      : 'Há pendências fora destes cartões. Consulte os achados, a fila, a comparação e a eficácia antes de decidir.'
  return `<p class="empty">${text}</p>`
}
