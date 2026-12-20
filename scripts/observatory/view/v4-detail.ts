import type { OrbitGoal, OrbitGoalObservation } from '../goals/types.js'
import { day, escapeHtml as escape, numberLabel } from './format.js'
import { position } from './v4-chart.js'
import { copyFor } from './v4-copy.js'

const states = {
  met: 'Meta atingida nesta rodada.',
  missed: 'A meta nãsample foi atingida.',
  insufficient: 'Ainda faltam casos ou condições para avaliar.',
  blocked: 'Avaliaçãsample bloqueada.',
  unmeasured: 'Sem mediçãsample disponível.',
}

function goalText(goal: OrbitGoal) {
  const { target } = goal
  const name = target.authority === 'frozen' ? 'Critério fixado' : 'Meta proposta'
  const direction = target.direction === 'at-most' ? 'até' : 'pelo menos'
  const fraction = target.fraction
  const exact = fraction ? ' (' + fraction.numerator + ' de ' + fraction.denominator + ')' : ''
  return name + ' · ' + direction + ' ' + numberLabel(target.percent) + '%' + exact
}

function count(sample: OrbitGoalObservation) {
  return numberLabel(sample.numerator) + ' de ' + numberLabel(sample.denominator)
}

function column(sample: OrbitGoalObservation) {
  return `<div class="v4-detail-bar">
 <b>${numberLabel(sample.percent)}%</b>
 <div aria-hidden="true"><i style="height:${position(sample.percent)}%"></i></div>
 <strong>${escape(sample.label)}</strong><small>${count(sample)} · ${day(sample.date)}</small>
 </div>`
}

function chart(goal: OrbitGoal, sample: OrbitGoalObservation) {
  const pair = goal.comparison
  const heading = pair ? 'Alternativas na mesma rodada' : 'Uma mediçãsample disponível'
  return `<figure><figcaption>${heading}<span>Meta ${numberLabel(goal.target.percent)}%</span></figcaption>
 <div class="v4-detail-plot">
 <div class="v4-detail-grid" aria-hidden="true">
 ${[100, 75, 50, 25, 0].map((v) => `<span style="bottom:${v}%">${v}%</span>`).join('')}
 <i style="bottom:${position(goal.target.percent)}%"></i></div>
 ${column(sample)}${pair ? column(pair.previous) : ''}</div></figure>`
}

function observation(goal: OrbitGoal) {
  const sample = goal.observation
  const copy = copyFor(goal.id)
  const reading = sample
    ? `<strong>${numberLabel(sample.percent)}%</strong><small>${count(sample)} ${escape(copy.unit)} · ${day(sample.date)}</small>`
    : '<strong>—</strong>'
  const planned = sample?.plannedDenominator
  const pending =
    sample && planned && planned > sample.denominator
      ? `<small>${sample.denominator} resultados de ${planned} previstos</small>`
      : ''
  return `<div class="v4-detail-content">
 <div class="v4-detail-summary"><span>Resultado observado</span>
 ${reading}${pending}
 <b>${goalText(goal)}</b>
 <p>${goal.target.direction === 'at-most' ? 'Quanto menos, melhor.' : 'Quanto mais, melhor.'}</p>
 <p>${states[goal.status]}</p></div>
 ${sample ? chart(goal, sample) : '<p>O gráfico aparece quando houver um resultado verificado.</p>'}
 </div>`
}

function evidence(goal: OrbitGoal) {
  const { comparison, observation: sample, target, sources } = goal
  return `<details class="v4-detail-proof"><summary>Como calcular e onde conferir</summary>
 <p>${escape(goal.formula)}</p>
 ${sample ? `<p>${escape(sample.scope)}</p>` : ''}
 ${comparison ? `<p>${escape(comparison.note)}</p>` : ''}
 ${target.minimumSample !== null ? `<p>Amostra mínima de ${numberLabel(target.minimumSample)}.</p>` : ''}
 ${goal.blockers.map((note) => `<p>${escape(note)}</p>`).join('')}
 <ul>${sources.map((source) => `<li>${escape(source.label)} · <code>${escape(source.path)}</code></li>`).join('')}</ul>
 </details>`
}

function demo(goal: OrbitGoal) {
  const values =
    goal.target.direction === 'at-most' ? [32, 24, 26, 15, 8, 4] : [38, 54, 49, 68, 73, 84]
  const axis = values.map((v, i) => `<span>V${i + 1}<b>${v}%</b></span>`).join('')
  const points = values.map((v, i) => `${i * 100 + 50},${200 - 2 * v}`).join(' ')
  const y = 200 - 2 * goal.target.percent
  return `<details class="v4-detail-demo"><summary data-demo>
 <span>Simular evoluçãsample por versãsample</span><span>Fechar simulaçãsample</span></summary>
 <p><b>Exemplo fictício</b> · Seis versões imaginárias com 100 casos cada. A linha tracejada marca a meta de ${numberLabel(goal.target.percent)}%.</p>
 <svg aria-hidden="true" viewBox="0 0 600 200" preserveAspectRatio="none">
 <path d="M0 ${y}H600" stroke="var(--amber)" stroke-width="2" stroke-dasharray="6 5"/>
 <polyline points="${points}" fill="none" stroke="currentColor" stroke-width="3"/>
 ${values.map((v, i) => `<circle cx="${i * 100 + 50}" cy="${200 - 2 * v}" r="5" fill="currentColor"/>`).join('')}
 </svg><div>${axis}</div></details>`
}

/** Render only measured alternatives as evidence. Keep the optional illustration separate. */
export function individual(goal: OrbitGoal): string {
  const copy = copyFor(goal.id)
  const intro = `<button type="button" data-back-chart>← Todas as categorias</button>
 <h2>${escape(copy.example ? copy.title : goal.label)}</h2>`
  if (goal.targetUnavailable)
    return `<article class="v4-detail">${intro}<p>Critério e resultado em revisãsample. Confira as fontes antes de avaliar.</p></article>`
  return `<article class="v4-detail">${intro}
 <p>${escape(copy.example ? copy.question : goal.description)}</p>
 ${copy.example ? `<p class="v4-detail-example"><b>Exemplo</b> ${escape(copy.example)}</p>` : ''}
 ${observation(goal)}
 ${evidence(goal)}
 ${goal.observation ? demo(goal) : ''}
 </article>`
}
