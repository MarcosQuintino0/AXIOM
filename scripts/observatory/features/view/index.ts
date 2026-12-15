import { readFileSync } from 'node:fs'

import { escapeHtml } from '../../view/format.js'
import type { FeatureMap } from '../types.js'
import { renderConnections } from './connections.js'
import { renderDecisions } from './decisions.js'
import { brandMark, countLabel, featureIcon } from './format.js'
import { renderJourneys } from './journeys.js'
import { renderTree, treeSelectionCss } from './tree.js'
import { featureGroups } from './tree-layout.js'

function header(fingerprint: string): string {
  return `<header class="topbar">
    <div class="wrap">
      <div class="brand">${brandMark()}<span>QA <b>Intelligence</b></span></div>
      <div class="catalog-ref">${featureIcon('revision')}<span>Catálogo</span><code>${escapeHtml(fingerprint.slice(0, 8))}</code></div>
    </div>
  </header>`
}

function overview(model: FeatureMap, areas: number): string {
  return `<div class="overview-row">
    <div><h1>Mapa de funcionalidades</h1>
      <p class="counts">
        <span><b>${areas}</b> ${countLabel(areas, 'área')}</span>
        <span><b>${model.skills.length}</b> ${countLabel(model.skills.length, 'skill')}</span>
        <span><b>${model.tools.length}</b> ${countLabel(model.tools.length, 'ferramenta')} no catálogo</span>
      </p>
    </div>
    <nav class="section-tabs" aria-label="Áreas do mapa">
      <a href="#arvore">${featureIcon('tree')}<span>Árvore</span></a>
      <a href="#jornadas">${featureIcon('journey')}<span>Jornadas</span></a>
      <a href="#conexoes">${featureIcon('connections')}<span>Conexões</span></a>
      <a href="#como-o-agente-pensa">${featureIcon('decisions')}<span>Como o agente pensa</span></a>
    </nav></div>`
}

function journeySelectionCss(count: number): string {
  if (!count) return ''
  const selected = [
    '.journeys-screen:not(:has(.journey:target)) [data-journey-number="1"]',
    ...Array.from(
      { length: count },
      (_, index) =>
        `.journeys-screen:has(.journey:nth-child(${index + 1}):target) [data-journey-number="${index + 1}"]`,
    ),
  ].join(',\n')
  return `:is(${selected}) { background: #302844; border-color: #665184; color: #e0d5ff; }`
}

function styles(model: FeatureMap): string {
  return ['shell.css', 'tree.css', 'journeys.css', 'extras.css']
    .map((name) => readFileSync(new URL(name, import.meta.url), 'utf8'))
    .concat(treeSelectionCss(model.skills.length), journeySelectionCss(model.journeys.length))
    .join('\n')
}

/** Generate an offline document with fragment navigation and no browser script dependency. */
export function renderFeatures(model: FeatureMap): string {
  const groups = featureGroups(model.skills)
  return `<!doctype html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="color-scheme" content="dark">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
      <title>Mapa de funcionalidades · QA Intelligence</title>
      <style>${styles(model)}</style>
    </head>
    <body>
      ${header(model.fingerprint)}
      <main class="wrap">
        ${overview(model, groups.length)}
        <section class="screen tree-screen" id="arvore" aria-label="Árvore de funcionalidades" tabindex="-1">${renderTree(model, groups)}</section>
        <section class="screen journeys-screen" id="jornadas" aria-label="Jornadas" tabindex="-1">${renderJourneys(model)}</section>
        <section class="screen connections-screen" id="conexoes" aria-label="Conexões" tabindex="-1">${renderConnections(model)}</section>
        <section class="screen decisions-screen" id="como-o-agente-pensa" aria-label="Como o agente pensa" tabindex="-1">${renderDecisions(model)}</section>
      </main>
      <footer class="wrap footer">
        <span>Caminhos sugeridos · As etapas dependem do caso.</span>
        <span>Fontes · Catálogo de ferramentas e contratos das skills</span>
      </footer>
    </body>
  </html>
  `
}
