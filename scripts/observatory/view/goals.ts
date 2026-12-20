import type { OrbitGoalArea } from '../goals/index.js'
import type { Observatory } from '../types.js'
import { day, escapeHtml as escape, icon, numberLabel } from './format.js'
import type { DashboardRun } from './hub.js'

type Goal = OrbitGoalArea['goals'][number]
type Observation = NonNullable<Goal['observation']>
type GoalStatus = Goal['status']
type Evidence = 'comparable' | 'preliminary' | 'absent'

const statusLabels: Record<GoalStatus, string> = {
  met: 'Meta atingida',
  missed: 'Fora da meta',
  insufficient: 'Amostra insuficiente',
  unmeasured: 'Sem medição',
  blocked: 'Avaliação bloqueada',
}

const authorityLabels: Record<Goal['target']['authority'], string> = {
  proposed: 'Meta proposta',
  frozen: 'Critério congelado',
}

const evidenceLabels: Record<Evidence, string> = {
  comparable: 'Dados para avaliar a meta',
  preliminary: 'Evidência parcial',
  absent: 'Sem observação',
}

const summaryCards = [
  { state: 'met', label: statusLabels.met, description: 'Cumpriram o valor esperado' },
  { state: 'missed', label: statusLabels.missed, description: 'Ficaram fora do valor esperado' },
  {
    state: 'insufficient',
    label: statusLabels.insufficient,
    description: 'Requer uma amostra elegível',
  },
  {
    state: 'unmeasured',
    label: statusLabels.unmeasured,
    description: 'Falta uma medição aplicável',
  },
  { state: 'blocked', label: statusLabels.blocked, description: 'Há uma condição pendente' },
] as const satisfies ReadonlyArray<{ state: GoalStatus; label: string; description: string }>

function goalStatus(goal: Goal): string {
  return `<span class="orbit-goal-status" data-state="${goal.status}">${statusLabels[goal.status]}</span>`
}

function percentage(value: number): string {
  return `${numberLabel(value)}%`
}

function threshold(target: Goal['target']): string {
  const direction = target.direction === 'at-least' ? 'Pelo menos' : 'No máximo'
  return `${direction} ${percentage(target.percent)}`
}

function observationValue(observation: Observation): string {
  const { denominator, numerator, plannedDenominator, unit } = observation
  const pending = plannedDenominator !== null && plannedDenominator > denominator
  return `<strong>${percentage(observation.percent)}</strong>
    <small>${numberLabel(numerator)} de ${numberLabel(denominator)} ${escape(unit)}</small>
    ${pending ? `<small>${numberLabel(denominator)} resultados de ${numberLabel(plannedDenominator)} previstos</small>` : ''}
    <small><time datetime="${escape(observation.date)}">${day(observation.date)}</time></small>`
}

function comparisonDetail(comparison: Goal['comparison']): string {
  if (!comparison) return '<p>Sem par comparável registrado.</p>'
  const sign = comparison.deltaPoints > 0 ? '+' : ''
  const previous = comparison.previous
  return `<p><b>${escape(previous.label)}</b> · ${percentage(previous.percent)} (${previous.numerator}/${previous.denominator}) · ${day(previous.date)}</p>
    <p>A observação em destaque difere ${sign}${numberLabel(comparison.deltaPoints)} p.p. deste par.</p>
    <p>${escape(comparison.note)}</p>
    ${sourcesDetail([previous.source])}`
}

function sourcesDetail(sources: Goal['sources']): string {
  if (!sources.length) return '<p>Sem referência registrada.</p>'
  return `<ul class="orbit-goal-sources">${sources
    .map((source) => `<li>${escape(source.label)} <code>${escape(source.path)}</code></li>`)
    .join('')}</ul>`
}

function minimumSample(target: Goal['target']): string {
  if (target.minimumSample === null) return 'Sem mínimo numérico definido.'
  return `Amostra mínima de ${numberLabel(target.minimumSample)}.`
}

function goalTarget(target: Goal['target']): string {
  const fraction = target.fraction
  return `<strong>${threshold(target)}</strong>${fraction ? `<small>Fração exata de ${numberLabel(fraction.numerator)} em ${numberLabel(fraction.denominator)}</small>` : ''}`
}

function scopedResult(goal: Goal): string {
  if (goal.status !== 'insufficient' || !goal.thresholdResult) return ''
  const result = goal.thresholdResult === 'met' ? 'dentro' : 'fora'
  return `<p class="orbit-goal-scope"><b>Neste recorte, o valor ficou ${result} da meta.</b></p>`
}

function goalScale(goal: Goal): string {
  const last = goal.observation
  const fill = last ? `<i style="--orbit-goal-fill:${last.percent}%"></i>` : ''
  return `<div class="orbit-goal-scale" data-state="${goal.status}" aria-hidden="true">
    <div class="orbit-goal-track">${fill}<b style="--orbit-goal-target:${goal.target.percent}%"></b></div>
    <div class="orbit-goal-axis"><span>0%</span><span>100%</span></div>
  </div>`
}

function blockerList(blockers: Goal['blockers']): string {
  if (!blockers.length) return ''
  return `<div class="orbit-goal-blockers"><h5>Condições da evidência</h5><ul>${blockers
    .map((blocker) => `<li>${escape(blocker)}</li>`)
    .join('')}</ul></div>`
}

function goalDetail(goal: Goal): string {
  const observationSource = goal.observation?.source
  return `<details class="orbit-goal-detail">
    <summary>${icon('tests')} Fórmula, amostra e fontes</summary>
    <div class="orbit-goal-detail-grid">
      <div><h5>Como se calcula</h5><p>${escape(goal.formula)}</p></div>
      <div><h5>Quantos casos são necessários?</h5><p>${minimumSample(goal.target)}</p></div>
      <div><h5>Comparação documentada</h5>${comparisonDetail(goal.comparison)}</div>
      ${observationSource ? `<div><h5>Fonte da observação</h5>${sourcesDetail([observationSource])}</div>` : ''}
      <div><h5>Fontes para auditoria</h5>${sourcesDetail(goal.sources)}</div>
    </div>
  </details>`
}

function goalCard(goal: Goal, area: OrbitGoalArea): string {
  if (goal.targetUnavailable) {
    return `<article class="orbit-goal-card" data-orbit-goal-row data-id="${escape(goal.id)}" data-area="${escape(area.id)}" data-status="${goal.status}" data-authority="pending">
      <header class="orbit-goal-card-head"><h4 tabindex="-1">${escape(goal.label)}</h4>${goalStatus(goal)}</header>
      <p data-orbit-goal-search>${escape(goal.description)}</p>
      <p>Critério e resultado em revisão.</p>${blockerList(goal.blockers)}
    </article>`
  }
  const last = goal.observation
  return `<article class="orbit-goal-card" data-orbit-goal-row data-id="${escape(goal.id)}" data-area="${escape(area.id)}" data-status="${goal.status}" data-authority="${goal.target.authority}">
    <header class="orbit-goal-card-head">
      <h4 tabindex="-1">${escape(goal.label)}</h4>
      ${goalStatus(goal)}
    </header>
    <p data-orbit-goal-search>${escape(goal.description)}</p>
    <dl class="orbit-goal-reading">
      <div><dt>Observação registrada</dt>
      <dd>${last ? observationValue(last) : '<strong class="orbit-goal-missing">Indisponível</strong>'}</dd></div>
      <div><dt>${authorityLabels[goal.target.authority]}</dt><dd>${goalTarget(goal.target)}</dd></div>
    </dl>
    ${last ? `<p class="orbit-goal-scope"><b>${escape(last.label)}</b> · ${escape(last.scope)}</p>` : ''}
    ${goalScale(goal)}
    ${scopedResult(goal)}
    ${blockerList(goal.blockers)}
    ${goalDetail(goal)}
  </article>`
}

function sectionHead(title: string, description: string, target: string, action: string): string {
  return `<header class="orbit-goals-head"><div><h1 tabindex="-1">${title}</h1><p>${description}</p></div>
    <button type="button" class="orbit-goal-button" data-jump="${target}">${action} ${icon('arrow')}</button>
  </header>`
}

function goalAreas(areas: OrbitGoalArea[]): string {
  return areas
    .map(
      (
        area,
      ) => `<section class="orbit-goal-area" data-orbit-goal-section data-area="${escape(area.id)}">
        <div class="orbit-goal-area-head"><h3 tabindex="-1">${escape(area.label)}</h3><p>${escape(area.description)}</p></div>
        ${areaAvailability(area)}
        ${area.goals.length ? `<div class="orbit-goal-cards">${area.goals.map((goal) => goalCard(goal, area)).join('')}</div>` : ''}
      </section>`,
    )
    .join('')
}

function areaAvailability(area: OrbitGoalArea): string {
  if (!area.availabilityNote && area.goals.length) return ''
  return `<div class="orbit-goal-area-notice" ${area.goals.length ? '' : 'data-orbit-goal-area-empty'}>
    <p>${escape(area.availabilityNote ?? 'Sem metas registradas nesta área.')}</p>
    ${area.sources?.length ? `<details class="orbit-goal-detail"><summary>Referências da área</summary>${sourcesDetail(area.sources)}</details>` : ''}
  </div>`
}

function filterOptions(options: ReadonlyArray<readonly [string, string]>): string {
  return options
    .map(([id, label]) => `<option value="${escape(id)}">${escape(label)}</option>`)
    .join('')
}

function goalFilters(areas: OrbitGoalArea[], total: number): string {
  return `<form class="orbit-goal-filters" data-orbit-goal-filters role="search" aria-label="Filtrar metas">
    <div><label for="orbit-goal-query">Buscar meta</label><input id="orbit-goal-query" type="search" name="query" placeholder="Nome ou capacidade"></div>
    <div><label for="orbit-goal-area">Área</label><select id="orbit-goal-area" name="area"><option value="">Todas as áreas</option>${filterOptions(areas.map(({ id, label }) => [id, label]))}</select></div>
    <div><label for="orbit-goal-status">Situação</label><select id="orbit-goal-status" name="status"><option value="">Todas as situações</option>${filterOptions(Object.entries(statusLabels))}</select></div>
    <div><label for="orbit-goal-authority">Tipo de meta</label><select id="orbit-goal-authority" name="authority"><option value="">Todos os tipos</option>${filterOptions(Object.entries(authorityLabels))}</select></div>
    <button type="reset" class="orbit-goal-button">Limpar filtros</button>
  </form>
  <p class="orbit-goal-results" role="status" data-orbit-goal-count>${total} de ${total} metas</p>`
}

function summaryCounts(goals: Goal[]): string {
  return `<dl class="orbit-goal-summary">${summaryCards
    .map(({ state, label, description }) => {
      const count = goals.filter((goal) => goal.status === state).length
      return `<div data-state="${state}"><dt>${label}</dt><dd><strong>${count}</strong><small>${description}</small></dd></div>`
    })
    .join('')}</dl>`
}

function evidenceState(goal: Goal): Evidence {
  if (!goal.observation) return 'absent'
  return goal.status === 'met' || goal.status === 'missed' ? 'comparable' : 'preliminary'
}

function evidenceSummary(goals: Goal[]): string {
  const counts = Object.entries(evidenceLabels).map(([state, label]) => ({
    state,
    label,
    count: goals.filter((goal) => evidenceState(goal) === state).length,
  }))
  return `<div class="orbit-goal-evidence-bar" aria-hidden="true">${counts
    .filter(({ count }) => count > 0)
    .map(
      ({ state, count }) =>
        `<i data-evidence="${state}" style="--orbit-evidence-count:${count}"></i>`,
    )
    .join('')}</div>
    <div class="orbit-goal-evidence-summary">${counts
      .map(
        ({ state, label, count }) =>
          `<span data-evidence="${state}"><b>${count}</b> ${label.toLocaleLowerCase('pt-BR')}</span>`,
      )
      .join('')}</div>`
}

function maturityArea(area: OrbitGoalArea): string {
  return `<section class="orbit-goal-maturity-area">
    <div class="orbit-goal-maturity-head"><div><h2>${escape(area.label)}</h2><p>${escape(area.description)}</p></div>
      <button type="button" class="orbit-goal-button" data-jump="goals" data-area="${escape(area.id)}">Metas da área ${icon('arrow')}</button>
    </div>
    ${areaAvailability(area)}
    ${
      area.goals.length
        ? `${evidenceSummary(area.goals)}
    <ul class="orbit-goal-evidence-list">${area.goals.map((goal) => maturityGoal(goal, area)).join('')}</ul>`
        : ''
    }
  </section>`
}

function maturityGoal(goal: Goal, area: OrbitGoalArea): string {
  const evidence = evidenceState(goal)
  return `<li>
    <span class="orbit-goal-evidence-tag" data-evidence="${evidence}">${evidenceLabels[evidence]}</span>
    <button type="button" class="orbit-goal-drill" data-jump="goals" data-area="${escape(area.id)}" data-goal-id="${escape(goal.id)}">${escape(goal.label)} ${icon('arrow')}</button>
    <span class="orbit-goal-evidence-scope">${goal.observation ? escape(goal.observation.scope) : statusLabels[goal.status]}</span>
  </li>`
}

function maturityLegend(): string {
  return `<dl class="orbit-goal-legend">
    <div data-evidence="comparable"><dt>${evidenceLabels.comparable}</dt><dd>Já é possível avaliar o resultado em relação à meta.</dd></div>
    <div data-evidence="preliminary"><dt>${evidenceLabels.preliminary}</dt><dd>Há uma observação. Ainda faltam casos ou outras condições para avaliar a meta.</dd></div>
    <div data-evidence="absent"><dt>Sem observação</dt><dd>Ainda falta uma medição aplicável à meta.</dd></div>
  </dl>`
}

/** Render the goal catalog using only evidence carried by the current dashboard snapshot. */
export function renderGoals(data: Observatory, run: DashboardRun): string {
  const areas = run.goals ?? []
  const goals = areas.flatMap((area) => area.goals)
  return `<div class="orbit-goals">
    ${sectionHead('Metas de qualidade', 'Veja o valor esperado, o resultado medido e o que falta para avaliar cada meta.', 'maturity', 'Mapa de maturidade')}
    ${goals.length ? summaryCounts(goals) : ''}
    ${
      areas.length
        ? `<section class="orbit-goal-catalog">
      <div class="orbit-goal-catalog-head">
        <div><h2>Catálogo de metas</h2><p>Uma meta proposta orienta medições futuras. Um critério congelado tem regra e valor definidos antes do teste.</p></div>
        <small>Revisão <code>${escape(data.revision)}</code></small>
      </div>
      ${goalFilters(areas, goals.length)}
      ${goalAreas(areas)}
      <p class="orbit-goal-empty" data-orbit-goal-empty hidden>Nenhuma meta corresponde aos filtros.</p>
    </section>`
        : '<p class="orbit-goal-empty">Catálogo de metas indisponível nesta revisão.</p>'
    }
  </div>`
}

/** Show maturity as availability of comparable evidence, including the scope of each observation. */
export function renderMaturity(_data: Observatory, run: DashboardRun): string {
  const areas = run.goals ?? []
  return `<div class="orbit-goals">
    ${sectionHead('Maturidade por evidência', 'Veja quais capacidades já têm dados para avaliar suas metas e onde ainda falta medir.', 'goals', 'Catálogo de metas')}
    ${maturityLegend()}
    ${areas.length ? `<div class="orbit-goal-maturity">${areas.map(maturityArea).join('')}</div>` : '<p class="orbit-goal-empty">Catálogo de metas indisponível nesta revisão.</p>'}
  </div>`
}

/** Expose high-level evidence status without claiming that the project passed a general threshold. */
export function goalSummary(_data: Observatory, run: DashboardRun): string {
  const goals = run.goals?.flatMap((area) => area.goals) ?? []
  return `<section class="orbit-goals orbit-goal-overview">
    <div class="orbit-goal-catalog-head">
      <div><h2>Metas de qualidade</h2><p>${goals.length ? `${goals.length} metas no catálogo · ${run.goals?.length} áreas` : 'Catálogo indisponível nesta revisão.'}</p></div>
      <div class="orbit-goal-actions">
        <button type="button" class="orbit-goal-button" data-jump="goals">Ver metas ${icon('arrow')}</button>
        <button type="button" class="orbit-goal-button" data-jump="maturity">Maturidade ${icon('arrow')}</button>
      </div>
    </div>
    ${goals.length ? summaryCounts(goals) : ''}
  </section>`
}
