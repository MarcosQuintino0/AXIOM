import { readFileSync } from 'node:fs'

import ts from 'typescript'

import type { Observatory, SkillDetail } from '../types.js'
import { engineering } from './engineering.js'
import { day, escapeHtml, icon, numberLabel } from './format.js'
import { detail, directory, orderedSkills, skillsWithOutcomes } from './skill.js'

function asset(file: string): string {
  return readFileSync(new URL(file, import.meta.url), 'utf8')
}

function browserScript(): string {
  return ts.transpileModule(asset('client.ts'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
    },
  }).outputText
}

function header(data: Observatory): string {
  return `<header class="bar-top">
    <div class="wrap">
    <div class="brand"><span>${icon('brand')}</span>QA Intelligence</div>
    <nav aria-label="Áreas do observatório">
      <button type="button" data-page aria-controls="skills" aria-pressed="true">${icon('skills')} Skills</button>
      <button type="button" data-page aria-controls="engineering" aria-pressed="false">${icon('engineering')} Engenharia</button>
    </nav>
    <div class="stamp">${icon('calendar')}<time datetime="${escapeHtml(data.generatedAt)}">${day(data.generatedAt)}</time></div>
    </div>
  </header>`
}

function stats(skills: SkillDetail[]): string {
  const cases = skills.reduce((total, skill) => total + skill.cases.length, 0)
  const checks = skills.flatMap((skill) => skill.checks)
  const approvals = checks.filter((check) => check.passed).length
  const losses = checks.length - approvals
  const indicator = losses ? 'loss' : checks.length ? 'gain' : 'neutral'
  return `<dl class="stats">
    <div><dt>${icon('skills')} Skills</dt><dd>${skills.length}</dd></div>
    <div><dt>${icon('scope')} Casos propostos</dt><dd>${numberLabel(cases)}</dd></div>
    <div><dt>${icon('tests')} Testes de contrato</dt><dd class="${indicator}">${checks.length ? approvals : '—'}<small> / ${checks.length}</small></dd></div>
    <div><dt>${icon('trend')} Skills com resultado</dt><dd>${skillsWithOutcomes(skills)}<small> / ${skills.length}</small></dd></div>
  </dl>`
}

function skillArea(skills: SkillDetail[]): string {
  const catalog = orderedSkills(skills)
  return `<h1>Desempenho das skills</h1>
    <p class="subtitle">Compare resultados por versão. Seleção, testes de contrato e desempenho em uso são medidos separadamente.</p>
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
export function renderObservatory(data: Observatory): string {
  return `<!doctype html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="color-scheme" content="dark">
      <title>Observatório de skills · QA Intelligence</title>
      <style>${asset('dashboard.css')}</style>
    </head>
    <body>
      ${header(data)}
      <main class="wrap">
        <noscript>Ative o JavaScript local para navegar entre as skills e consultar os gráficos.</noscript>
        <section id="skills" data-screen>${skillArea(data.skills)}</section>
        <section id="engineering" data-screen hidden>${engineering(data.engineering)}</section>
      </main>
      <footer class="wrap">QA Intelligence · Relatório local · Revisão <code>${escapeHtml(data.revision)}</code></footer>
      <script type="module">${browserScript()}</script>
    </body>
  </html>`
}
