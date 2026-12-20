import { readFileSync } from 'node:fs'

import ts from 'typescript'

import type { Observatory, SkillDetail } from '../types.js'
import { engineering } from './engineering.js'
import { day, escapeHtml, icon, numberLabel } from './format.js'
import { goalSummary, renderGoals, renderMaturity } from './goals.js'
import { architecture, controls, type DashboardRun, overview } from './hub.js'
import { laboratory, studyPreview } from './laboratory.js'
import { diagnosis, orbitHeader } from './orbit.js'
import { comparison, evolution, research } from './research.js'
import { detail, directory, orderedSkills, skillsWithOutcomes } from './skill.js'
import { executions, usage } from './usage.js'
import { dashboardShell } from './v4.js'

function asset(file: string): string {
  return readFileSync(new URL(file, import.meta.url), 'utf8')
}

function browserScript(file = 'client.ts'): string {
  return ts.transpileModule(asset(file), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
    },
  }).outputText
}

function header(data: Observatory): string {
  return `<header class="bar-top"><div class="wrap">
    <div class="brand"><span>${icon('brand')}</span>QA Intelligence</div>
    <nav aria-label="Áreas do observatório">
      <button type="button" data-page aria-controls="skills" aria-pressed="true">${icon('skills')} Skills</button>
      <button type="button" data-page aria-controls="engineering" aria-pressed="false">${icon('engineering')} Engenharia</button>
    </nav>
    <div class="stamp">${icon('calendar')}<time datetime="${escapeHtml(data.generatedAt)}">${day(data.generatedAt)}</time></div>
    </div></header>`
}

function orbitScreens(data: Observatory, run: DashboardRun) {
  return `<section id="overview" data-screen>${overview(data, run, studyPreview(run.unavailableStudies) + goalSummary(data, run))}</section>
 <section id="goals" data-screen hidden>${renderGoals(data, run)}</section>
 <section id="maturity" data-screen hidden>${renderMaturity(data, run)}</section>
 <section id="evolution" data-screen hidden>${evolution(data)}</section>
 <section id="laboratory" data-screen hidden>${laboratory(run.unavailableStudies)}</section>
 <section id="research" data-screen hidden>${research(data, run.unavailableStudies)}</section>
 <section id="comparison" data-screen hidden>${comparison(data)}</section>
 <section id="executions" data-screen hidden>${executions(data, run)}</section>
 <section id="usage" data-screen hidden>${usage(data, run)}</section>
 <section id="diagnosis" data-screen hidden>${diagnosis(run)}</section>`
}

function stats(skills: SkillDetail[]): string {
  const cases = skills.reduce((total, skill) => total + skill.cases.length, 0)
  const checks = skills.flatMap((skill) => skill.checks)
  const approvals = checks.filter((check) => check.passed).length
  const losses = checks.length - approvals
  const indicator = losses ? 'loss' : checks.length ? 'gain' : 'neutral'
  return `<dl class="stats">
    <div><dt>${icon('skills')} Skills</dt><dd>${skills.length}</dd></div>
    <div><dt>${icon('scope')} Exemplos</dt><dd>${numberLabel(cases)}</dd></div>
    <div><dt>${icon('tests')} Testes de contrato</dt><dd class="${indicator}">${checks.length ? approvals : '—'}<small> / ${checks.length}</small></dd></div>
    <div><dt>${icon('trend')} Com resultado funcional</dt><dd>${skillsWithOutcomes(skills)}<small> / ${skills.length}</small></dd></div>
  </dl>`
}

function skillArea(skills: SkillDetail[]): string {
  const catalog = orderedSkills(skills)
  return `<h1>Desempenho das skills</h1>
    <p class="subtitle">Escolha uma skill para ver como ela evoluiu, quais testes recebeu e quando usar.</p>
    ${stats(catalog)}
    <div class="workspace">
      ${directory(catalog)}
      <div class="details">
        ${catalog.map(detail).join('')}
        <div id="nothing" class="panel empty" ${catalog.length ? 'hidden' : ''}>
          ${icon('search')}<h2>Nenhuma skill encontrada</h2><p>Experimente outro termo ou limpe os filtros.</p>
        </div>
        <a class="back" href="#directory">Voltar ao catálogo ↑</a>
      </div>
    </div>`
}

/** Generate a self-contained offline dashboard with no network calls or raw case payloads. */
export function renderObservatory(data: Observatory, run?: DashboardRun): string {
  return `<!doctype html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="color-scheme" content="dark">
      <title>${run ? 'Quality Observatory · Órbita' : 'Observatório de skills'} · QA Intelligence</title>
      <style>${asset('dashboard.css')}${run ? ['hub.css', 'orbit.css', 'goals.css', 'research.css', 'usage.css', 'v4.css', 'v4-summary.css', 'v4-chart.css', 'v4-detail.css'].map(asset).join('\n') : ''}</style>
    </head>
    <body class="${run ? 'unified v4-active' : ''}">
      ${run ? dashboardShell(run) + '<div id="technical" hidden><button id="v4-return" type="button">← Voltar à Órbita</button>' : ''}
      ${run ? orbitHeader(data, run) : header(data)}
      <main class="wrap" id="report" tabindex="-1">
        <noscript>Ative o JavaScript local para navegar entre as skills e consultar os gráficos.</noscript>
        ${run ? orbitScreens(data, run) : ''}
        <section id="skills" data-screen ${run ? 'hidden' : ''}>${skillArea(data.skills)}</section>
        <section id="engineering" data-screen hidden>${engineering(data.engineering)}</section>
        ${
          run
            ? `<section id="architecture" data-screen hidden>${architecture(run.map)}</section>
          <section id="quality" data-screen hidden>${controls(run)}</section>`
            : ''
        }
      </main>
      <footer class="wrap">QA Intelligence · Relatório local · Revisão <code>${escapeHtml(data.revision)}</code></footer>
      ${run ? '</div>' : ''}
      <script type="module">${browserScript()}</script>
      ${run ? `<script type="module">${browserScript('goals-client.ts')}</script>` : ''}
    </body>
  </html>`
}
