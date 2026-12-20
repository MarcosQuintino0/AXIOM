import type { Observatory } from '../types.js'
import { day, escapeHtml as escape, icon } from './format.js'
import type { DashboardRun } from './hub.js'

const sections = [
  [
    'Painel',
    [
      ['overview', 'Visão geral', 'grid'],
      ['goals', 'Metas de excelência', 'scope'],
      ['maturity', 'Maturidade', 'skills'],
      ['evolution', 'Evolução histórica', 'trend'],
    ],
  ],
  [
    'Avaliações',
    [
      ['laboratory', 'Laboratórios', 'search'],
      ['research', 'Experimentos', 'tests'],
      ['comparison', 'Comparar versões', 'history'],
      ['executions', 'Execuções e missões', 'map'],
    ],
  ],
  [
    'Eficiência',
    [
      ['usage', 'Consumo e eficiência', 'trend'],
      ['diagnosis', 'Diagnóstico', 'alert'],
    ],
  ],
  [
    'Projeto',
    [
      ['skills', 'Skills', 'skills'],
      ['engineering', 'Engenharia', 'engineering'],
      ['architecture', 'Arquitetura', 'map'],
      ['quality', 'Qualidade', 'check'],
    ],
  ],
] as const

function areas(run: DashboardRun) {
  const links = run.goals
    ?.map(
      (area) =>
        `<button type="button" data-jump="goals" data-area="${escape(area.id)}" title="${escape(area.label)}"><i aria-hidden="true"></i><span>${escape(area.label)}</span></button>`,
    )
    .join('')
  return links ? '<div class="orbit-areas"><strong>Inteligência</strong>' + links + '</div>' : ''
}

function menu(run: DashboardRun) {
  return sections
    .map(([name, items], index) => {
      const links = items
        .map(
          ([id, label, symbol]) =>
            `<button type="button" data-page aria-controls="${id}" title="${label}" aria-pressed="${id === 'overview'}">${icon(symbol)}<span>${label}</span></button>`,
        )
        .join('')
      return `<div><strong>${name}</strong>${links}</div>${index === 0 ? areas(run) : ''}`
    })
    .join('')
}

/** Keep the compact skills-only report independent of project-level evidence. */
export function orbitHeader(data: Observatory, run: DashboardRun) {
  return `<a href="#report" class="orbit-skip">Ir para o conteúdo</a>
 <aside class="orbit-side">
 <div class="orbit-brand"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke-width="3" stroke-linecap="round"><path d="M3 12 16 5 29 12" stroke="#7ea6ff"/><path d="M3 19 16 12 29 19" stroke="#59cce7"/><path d="M3 26 16 19 29 26" stroke="#59dfb0"/></svg><div>Quality<span>Observatory</span></div>
 <button id="orbit-toggle" aria-label="Recolher menu" aria-controls="orbit-nav" aria-expanded="true">«</button></div>
 <nav id="orbit-nav" aria-label="Áreas do observatório">${menu(run)}</nav></aside>
 <div class="orbit-top">
 <div><b>QA Intelligence</b><span aria-hidden="true"> / </span><span id="orbit-location">Visão geral</span></div>
 <div><time datetime="${escape(data.generatedAt)}">${icon('calendar')} Gerado em ${day(data.generatedAt)} · UTC</time>
 <button type="button" data-jump="goals">${icon('scope')} Explorar metas</button></div></div>`
}

/** Group by observed state, with no extrapolation from a small sample or unmeasured goal. */
export function diagnosis(run: DashboardRun) {
  const goals = run.goals?.flatMap((area) => area.goals.map((goal) => ({ area, goal }))) ?? []
  const groups = [
    ['blocked', 'Critérios bloqueados', 'Verifique os requisitos obrigatórios antes de decidir.'],
    ['missed', 'Fora da meta', 'Confira as falhas e repita o protocolo em condições equivalentes.'],
    [
      'insufficient',
      'Evidência insuficiente',
      'Amplie a amostra antes de concluir que o resultado se mantém.',
    ],
    ['unmeasured', 'Sem medição', 'Defina a amostra e registre o resultado com a fonte.'],
  ] as const
  return `<h1>Diagnóstico</h1><p class="subtitle">Prioridades sugeridas pelas regras das metas. Uma lacuna indica o que conferir, sem atribuir causa.</p>
 ${
   goals.length
     ? groups
         .map(([status, label, action]) => {
           const rows = goals.filter(({ goal }) => goal.status === status)
           return `<section class="panel orbit-issue"><h2>${label} · ${rows.length}</h2><p>${action}</p>${rows.map(({ area, goal }) => `<button data-jump="goals" data-area="${escape(area.id)}" data-goal-id="${escape(goal.id)}"><span>${escape(area.label)}</span><b>${escape(goal.label)}</b>${icon('arrow')}</button>`).join('')}</section>`
         })
         .join('')
     : '<p>Catálogo indisponível. Não há base para classificar as metas.</p>'
 }`
}
