import type { OrbitGoalArea } from '../goals/index.js'
import { escapeHtml as escape, icon } from './format.js'
import type { DashboardRun } from './hub.js'
import { areaChart } from './v4-chart.js'
import { areaName, copyFor } from './v4-copy.js'
import { individual } from './v4-detail.js'
import { costs, summary } from './v4-summary.js'

const design = {
  investigation: ['search', 'O agente encontra e comprova defeitos?', '#86acff', '#526fa4'],
  knowledge: ['skills', 'A busca entrega a fonte certa?', '#48d8bf', '#328c84'],
  automation: ['engineering', 'Os testes detectam regressões?', '#b6a0fe', '#796aa6'],
  security: ['scope', 'Os controles defensivos funcionam?', '#f3b875', '#996633'],
  orchestration: ['map', 'Cada pedido chega ao destino certo?', '#67cbe8', '#4287a2'],
  harness: ['tests', 'A execução respeita os bloqueios?', '#ee94bc', '#995777'],
} as const

const themes = new Map(Object.entries(design))

function theme(id: string) {
  return themes.get(id) ?? design.investigation
}

function navigation(areas: OrbitGoalArea[]) {
  const items = areas
    .map(({ id }) => {
      const [symbol, , color] = theme(id)
      return `<button type="button" data-v4-area="${escape(id)}" aria-pressed="false" style="--v4-accent:${color}">${icon(symbol)}${escape(areaName(id))}</button>`
    })
    .join('')
  return `<aside class="v4-side">
 <div class="v4-brand"><svg width="46" height="46" viewBox="-25 -25 50 50" aria-hidden="true">
 <g transform="rotate(-38)" fill="none" stroke="#88afff" stroke-width="2.2"><circle r="15"/><ellipse rx="23" ry="8"/></g>
 <circle cx="17" cy="-14" r="4" fill="#62e2b9"/></svg>Órbita</div>
 <nav aria-label="Painel de resultados">
 <strong>QA Intelligence</strong><button type="button" data-v4-area="home" aria-pressed="true">${icon('grid')}Visão geral</button>
 <strong>Áreas</strong>${items}
 <button type="button" data-v4-area="cost" aria-pressed="false">${icon('trend')}Custo das missões</button>
 <button type="button" data-technical>${icon('engineering')}Painel técnico</button></nav></aside>`
}

function singlePanels(area: OrbitGoalArea) {
  const buttons = area.goals
    .map(
      ({ id }) =>
        `<button type="button" data-individual="${escape(id)}" aria-pressed="false">${escape(copyFor(id).title)}</button>`,
    )
    .join('')
  const panels = area.goals
    .map((goal) => `<div data-single="${escape(goal.id)}" hidden>${individual(goal)}</div>`)
    .join('')
  return `<div data-drill hidden>${panels}<div class="v4-switch"><h2>Categorias</h2>${buttons}</div></div>`
}

function areaPanel(area: OrbitGoalArea) {
  const [, intro, accent, bar] = theme(area.id)
  return `<section data-v4-screen="${escape(area.id)}" style="--v4-accent:${accent};--v4-bar:${bar}" hidden>
 <header class="v4-heading"><h1>${escape(areaName(area.id))}</h1><p>${intro}</p></header>
 ${areaChart(area)}${singlePanels(area)}</section>`
}

/** Keep the operational reading separate from the full engineering report. */
export function dashboardShell(run: DashboardRun) {
  const areas = run.goals ?? []
  return `<div id="v4">${navigation(areas)}
 <main tabindex="-1" id="v4-content">
 <section data-v4-screen="home">${summary(run)}</section>
 ${areas.map(areaPanel).join('')}
 <section data-v4-screen="cost" hidden>${costs(run)}</section>
 </main></div>`
}
