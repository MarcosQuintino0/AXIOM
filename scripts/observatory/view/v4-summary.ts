import type { OrbitGoalArea } from '../goals/index.js'
import { escapeHtml, icon, numberLabel } from './format.js'
import type { DashboardRun } from './hub.js'
import { operationStudy } from './usage-study-data.js'
import { position } from './v4-chart.js'
import { areaName, copyFor } from './v4-copy.js'

type Goal = OrbitGoalArea['goals'][number]
const symbols = new Map<string, Parameters<typeof icon>[0]>([
  ['investigation', 'search'],
  ['knowledge', 'skills'],
  ['automation', 'engineering'],
  ['security', 'scope'],
  ['orchestration', 'map'],
  ['harness', 'grid'],
])

const states: Record<Goal['status'], string> = {
  met: 'Critério atendido',
  missed: 'Fora da meta',
  insufficient: 'Amostra insuficiente',
  blocked: 'Avaliação bloqueada',
  unmeasured: 'Sem medição',
}

function missing(reason: string) {
  return `<strong class="v4-summary-empty">Sem medição</strong><span class="v4-summary-note">${reason}</span>`
}

function reading(goal: Goal) {
  if (goal.targetUnavailable) return missing('Critério e resultado em revisão.')
  const { observation, target } = goal
  if (!observation) return missing('Aguardando dados para calcular o resultado.')
  const sign = target.direction === 'at-most' ? '≤' : '≥'
  const kind = target.authority === 'proposed' ? 'Meta proposta' : 'Critério'
  return `<span class="v4-summary-value">
    <strong>${numberLabel(observation.percent)}%</strong>
    <span>${kind} ${sign} ${numberLabel(target.percent)}%</span>
    </span>
    <span class="v4-summary-bar" aria-hidden="true">
      <span style="width:${position(observation.percent)}%"></span>
      <i style="left:${position(target.percent)}%"></i>
    </span>
    <span class="v4-summary-note">${observation.numerator} de ${observation.denominator} · ${states[goal.status]}</span>`
}

function card(area: OrbitGoalArea) {
  const goal = area.goals[0]
  const title = goal ? copyFor(goal.id).title : area.description
  return `<button type="button" class="v4-summary-card" data-v4-area="${escapeHtml(area.id)}">
    <span class="v4-summary-name">${icon(symbols.get(area.id) ?? 'grid')}${escapeHtml(areaName(area.id))}<span aria-hidden="true">↗</span></span>
    <span class="v4-summary-title">${escapeHtml(title)}</span>
    ${goal ? reading(goal) : missing('Aguardando a primeira avaliação.')}
  </button>`
}

/** A card represents one category and never an average across unrelated samples. */
export function summary(run: DashboardRun): string {
  const areas = run.goals ?? []
  const content = areas.length
    ? `<p>Um indicador por área. Selecione uma área para explorar as outras categorias.</p>
       <div class="v4-summary-grid">${areas.map(card).join('')}</div>`
    : '<p>Catálogo de metas indisponível nesta revisão.</p>'
  return `<div class="v4-summary"><h1>Visão geral</h1>${content}</div>`
}

const missions = operationStudy.samples[2]
const arms = ['A · referência', 'B · candidata'] as const

function comparison(
  title: string,
  key: 'correct' | 'dollars' | 'seconds',
  scale: number,
  format: (value: number) => string,
) {
  const bars = missions.arms.map((arm, index) => {
    const value = arm[key]
    return `<div class="v4-cost-row">
      <span>${arms[index]}</span>
      <span class="v4-summary-bar" aria-hidden="true"><span style="width:${(100 * value) / scale}%"></span></span>
      <strong>${format(value)}</strong>
    </div>`
  })
  return `<section class="v4-cost"><h2>${title}</h2>${bars.join('')}</section>`
}

/** Compare both arms on the same scale, keeping judge fees outside the operators' totals. */
export function costs(run: DashboardRun): string {
  const header = '<div class="v4-summary"><h1>Custo das missões</h1>'
  if (!run.unavailableStudies || run.unavailableStudies.includes(operationStudy.id)) {
    return (
      header + '<p>Dados das missões em revisão. As fontes ainda não foram confirmadas.</p></div>'
    )
  }
  const count = missions.count
  const judgeCost = operationStudy.judgeDollars.toLocaleString('pt-BR')
  return `${header}
    <p>Orchestration Core · As mesmas ${count} missões para cada alternativa · ${operationStudy.id}</p>
    ${comparison('Decisões corretas com prova', 'correct', count, (n) => n + ' de ' + count)}
    ${comparison('Custo estimado das ' + count + ' missões', 'dollars', 1, (n) => 'US$ ' + numberLabel(n))}
    ${comparison('Tempo mediano por missão', 'seconds', 60, (n) => numberLabel(n) + ' s')}
    <p class="v4-cost-note">Os tempos incluem as ${missions.arms[1].incomplete} tentativas interrompidas de B.
    A avaliação das respostas custou cerca de US$ ${judgeCost} à parte.</p>
  </div>`
}
