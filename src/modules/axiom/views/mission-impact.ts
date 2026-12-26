/** What the change may affect, apart from what the tests really checked. */
import { esc, facts, type LucideName, mark, type Tone } from '../design/components.js'
import { block, disclosure, line } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { AttemptView, CaseView, ImpactItem } from '../missions/model.js'
import { isWhole, readingsOf } from './case-readings.js'
import { conclusive, decisive, everyCase } from './case-shared.js'
import type { MissionProps } from './mission-shared.js'

const reachMarks: Record<ImpactItem['reach'], [Tone, LucideName, string]> = {
  direct: ['warn', 'eye', 'Pode ser afetado'],
  indirect: ['warn', 'eye', 'Efeito indireto'],
  outside: ['idle', 'minus', 'Fora do escopo'],
}
const impactLine = ({ from, to, reason, reach }: ImpactItem) =>
  line({
    title: [from, to].filter(Boolean).join(' → '),
    lines: [{ text: reason }],
    markHtml: mark(...reachMarks[reach]),
  })

/** Areas named by the agents, as they wrote them. */
function agentImpact(attempt: AttemptView) {
  return (attempt.turns ?? []).flatMap(({ answer, role }) => {
    if (answer?.task !== 'analyze' || !answer.impact.length) return []
    const who = role.kind === 'coordinator' ? 'Coordenador' : `Executor ${role.number}`
    return [`<h3>Segundo o ${who}</h3>`, ...answer.impact.map(impactLine)]
  })
}

function score({ impact }: AttemptView) {
  if (!impact) return ''
  const rows = facts(impact.factors.map((item) => ({ name: item.label, value: `+${item.points}` })))
  return `<details id="impact-score"><summary>Prioridade de teste · ${Number(impact.score)} de 10</summary>${rows}<small>A escala ordena os testes. Ela não estima a probabilidade de defeito.</small></details>`
}

/** Everything that the analysis raised. Empty until the engine or an agent records it. */
function raised({ desk }: MissionProps, attempt: AttemptView) {
  const written = agentImpact(attempt)
  const { impact } = attempt
  if (!impact && !written.length) return ''
  const commits = desk.catalog
    .manifest(attempt.version)
    .commits.map(
      (item) =>
        `<p class="v2-quiet"><code>${esc(item.sha)}</code> ${esc(item.repository)} · ${esc(item.summary)}</p>`,
    )
  const mapped = (impact?.items ?? []).map(impactLine)
  return [
    ...commits,
    ...written,
    written.length && mapped.length ? '<h3>Segundo o mapa de módulos</h3>' : '',
    ...mapped,
    score(attempt),
  ].join('')
}

/** What the change may affect, while the investigation runs. */
export function impactBlock(props: MissionProps, attempt: AttemptView) {
  const html = raised(props, attempt)
  return html && block({ id: 'impact', icon: 'network', title: 'Impacto' }, html)
}

interface Checked {
  right: number
  different: number
}

/** Checks of the cases that reached a conclusion, by name, with how many cases saw each result. */
export function checkedPoints(cases: CaseView[]): Map<string, Checked> {
  const points = new Map<string, Checked>()
  for (const item of cases) {
    const evidence = decisive(item)?.evidence
    if (!evidence || !conclusive(item, evidence)) continue
    if (item.status !== 'passed' && item.status !== 'failed') continue
    const byLabel = Map.groupBy(
      readingsOf(evidence, item.spec.program).filter(({ weak }) => !weak),
      (reading) => (isWhole(reading) ? item.spec.title : reading.label),
    )
    for (const [label, readings] of byLabel) {
      const known = points.get(label) ?? { right: 0, different: 0 }
      if (readings.some(({ differs }) => differs)) known.different += 1
      else known.right += 1
      points.set(label, known)
    }
  }
  return points
}

function checkedLine([label, { right, different }]: [string, Checked]) {
  const parts = [
    different && `diferente em ${plural(different, 'caso', 'casos')}`,
    right && `certo em ${plural(right, 'caso', 'casos')}`,
  ].filter(Boolean)
  const text = parts.join(', ')
  return line({
    title: label,
    lines: [],
    markHtml: different ? mark('fail', 'circle-x', text) : mark('pass', 'circle-check', text),
  })
}

/** After the end: what was verified in sight, and what was only raised closed below it. */
export function impactResult(props: MissionProps, attempt: AttemptView) {
  const points = [...checkedPoints(everyCase(attempt))].toSorted(
    ([, one], [, other]) => other.different - one.different,
  )
  const html = raised(props, attempt)
  if (!points.length && !html) return ''
  return block(
    { id: 'impact', icon: 'network', title: 'Impacto' },
    '<h3>Verificado nos testes</h3>',
    points.length ? points.map(checkedLine).join('') : '<p>Nenhum ponto teve conclusão.</p>',
    html && '<h3>Possível, segundo a análise</h3>',
    html && '<p>Aparecer nesta lista não significa que a área falhou nem que foi testada.</p>',
    html && disclosure({ id: 'impact-raised', label: 'Ver áreas apontadas', kind: 'more' }, html),
  )
}
