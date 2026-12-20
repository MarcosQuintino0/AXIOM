import type { OrbitGoalArea } from '../goals/index.js'
import { escapeHtml as escape, icon, numberLabel } from './format.js'
import { copyFor } from './v4-copy.js'

type Goal = OrbitGoalArea['goals'][number]

function count(goal: Goal): string {
  const sample = goal.observation
  if (!sample || goal.targetUnavailable) return 'Sem medição'
  return numberLabel(sample.numerator) + ' de ' + numberLabel(sample.denominator)
}

function status(goal: Goal): string {
  if (goal.targetUnavailable) return 'Critério e resultado em revisão.'
  if (goal.status === 'blocked') {
    const sample = goal.observation
    if (sample?.plannedDenominator && sample.plannedDenominator > sample.denominator)
      return (
        numberLabel(sample.denominator) +
        ' de ' +
        numberLabel(sample.plannedDenominator) +
        ' séries concluídas.'
      )
    return 'Avaliação bloqueada.'
  }
  const notes = {
    met: 'Meta atingida nesta rodada.',
    missed: 'A meta não foi atingida.',
    insufficient: 'Ainda faltam casos ou condições para avaliar.',
    unmeasured: 'Sem medição disponível.',
  }
  return notes[goal.status]
}

function targetLabel(goal: Goal): string {
  if (goal.targetUnavailable) return '<b>Em revisão</b><small>Meta indisponível</small>'
  const { authority, direction, percent } = goal.target
  const bound = direction === 'at-most' ? 'Até ' : 'Mín. '
  const label = authority === 'frozen' ? 'Critério fixado' : 'Meta proposta'
  return `<b>${bound}${numberLabel(percent)}%</b><small>${label}</small>`
}

/** Only finite percentages are safe for inline chart geometry. */
export function position(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw new Error('Invalid goal chart percentage')
  return value
}

function plot(goal: Goal): string {
  const sample = goal.observation
  const bar = sample
    ? `<i data-result="${position(sample.percent)}" style="height:${sample.percent}%"></i>`
    : '<i class="v4-missing"></i>'
  const target = position(goal.target.percent)
  return `<span class="v4-track" aria-hidden="true">${bar}
    <i data-target="${target}" style="bottom:${target}%"></i></span>`
}

function column(goal: Goal, index: number): string {
  const id = escape(goal.id)
  const copy = copyFor(goal.id)
  const sample = goal.observation
  const percent = !goal.targetUnavailable && sample ? numberLabel(sample.percent) + '%' : '—'
  const graphic = goal.targetUnavailable
    ? '<span class="v4-track" aria-hidden="true"><i class="v4-missing"></i></span>'
    : plot(goal)
  return `<button type="button" data-column="${id}" aria-pressed="${index === 0}" aria-controls="reading-${id}" title="${escape(copy.title)}">
    <strong>${percent}</strong><small>${count(goal)}</small>
    ${graphic}
    <span class="v4-category">${copy.short.split('|').map(escape).join('<br>')}</span>
    ${targetLabel(goal)}
  </button>`
}

function direction(goal: Goal): string {
  if (goal.targetUnavailable) return 'Em revisão'
  return goal.target.direction === 'at-most' ? 'Quanto menos, melhor.' : 'Quanto mais, melhor.'
}

function reading(goal: Goal, index: number): string {
  const id = escape(goal.id)
  const copy = copyFor(goal.id)
  const unit = goal.observation && !goal.targetUnavailable ? ' ' + escape(copy.unit) : ''
  const example = goal.targetUnavailable
    ? '<p>O protocolo ou o relatório mudou ou está ausente.</p>'
    : `<p><b>Exemplo</b> ${escape(copy.example)}</p>`
  return `<article id="reading-${id}" data-reading="${id}" ${index ? 'hidden' : ''}>
    <header><h2>${escape(copy.title)}</h2>
      <button type="button" data-individual="${id}">Ver gráfico individual ${icon('arrow')}</button>
    </header>
    <p>${escape(copy.question)}</p>
    ${example}
    <dl>
      <div><dt>Resultado</dt><dd>${count(goal)}${unit}</dd></div>
      <div><dt>Como ler</dt><dd>${direction(goal)}</dd></div>
      <div><dt>Situação</dt><dd data-state="${escape(goal.status)}">${status(goal)}</dd></div>
    </dl>
  </article>`
}

function chart(goals: Goal[]): string {
  const axis = [100, 75, 50, 25, 0]
    .map((value) => `<span style="bottom:${value}%">${value}%</span>`)
    .join('')
  return `<div class="v4-comparison">
    <header><h2>Resultados por categoria</h2>
      <div class="v4-key"><span>Resultado</span><span>Meta</span></div>
    </header>
    <p>Escolha uma coluna para entender o resultado.</p>
    <div class="v4-plot">
      <div class="v4-axis" aria-hidden="true">${axis}</div>
      <div class="v4-columns" role="group" aria-label="Categorias e metas">
        ${goals.map(column).join('')}
      </div>
    </div>
  </div>
  <div aria-live="polite">${goals.map(reading).join('')}</div>`
}

/** Display all measured categories on one scale without deriving verdicts from rounded labels. */
export function areaChart(area: OrbitGoalArea): string {
  const content = area.goals.length
    ? chart(area.goals)
    : `<article data-empty-area>${icon('scope')}<h2>Ainda sem avaliação publicada</h2>
      <p>Não há meta ou resultado verificável para esta área.</p></article>`
  return `<div class="v4-chart" data-chart-area="${escape(area.id)}">${content}</div>`
}
