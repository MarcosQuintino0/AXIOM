import { esc } from './format.js'
import type { ReportModel } from './model.js'
import { analysisView } from './panel-analysis.js'
import { detailView } from './panel-detail.js'
import { overviewView } from './panel-overview.js'
import { ranked } from './panel-parts.js'
import { printsView } from './panel-prints.js'
import { panelStyle } from './panel-style.js'
import { renderScreenPanel } from './screen-panel.js'
import { document } from './style.js'

function tabs(model: ReportModel, prints: boolean): string {
  const links = [
    '<a href="#vista-geral">Visão geral</a>',
    '<a href="#vista-analise">Análise</a>',
    ...(prints ? ['<a href="#vista-prints">Prints</a>'] : []),
  ]
  return `<div class="barra"><div><strong>Performance de ${esc(model.produto)}</strong>
<nav class="abas" aria-label="Partes do painel">${links.join('')}</nav></div></div>`
}

/** Standalone dashboard: no scripts and no network. The views are switched by CSS alone. */
export function renderPanel(model: ReportModel): string {
  if (model.telas) return renderScreenPanel(model, model.telas)
  const prints = printsView(model)
  const body = `${tabs(model, prints !== '')}<main>
${overviewView(model)}
${analysisView(model)}
${ranked(model).map(detailView).join('\n')}
${prints}
</main>`
  return document(`Performance · ${esc(model.produto)}`, panelStyle, body)
}
