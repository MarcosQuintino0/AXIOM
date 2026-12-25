import { esc } from './format.js'
import { wholeStyle, wholeView } from './joint-views.js'
import type { ReportModel } from './model.js'
import { analysisView } from './panel-analysis.js'
import { detailView } from './panel-detail.js'
import { overviewView } from './panel-overview.js'
import { ranked } from './panel-parts.js'
import { printsView } from './panel-prints.js'
import { panelStyle } from './panel-style.js'
import type { ScreenReport } from './screen-model.js'
import { screenStyle } from './screen-style.js'
import { screenDetail, screenOverview, screenPictures } from './screen-views.js'
import { document } from './style.js'

interface Tab {
  anchor: string
  name: string
}

const hasApi = ({ achados, sem_recomendacao: kept }: ReportModel) =>
  achados.length + kept.length > 0

/** One pictures view for both sides, or nothing when there is no picture. */
function pictures(model: ReportModel, telas: ScreenReport): string {
  const api = printsView(model)
  const screen = screenPictures(telas)
  if (!screen) return api
  if (api) return `${api.slice(0, -'</div>'.length)}\n${screen}</div>`
  return `<div class="vista" id="vista-prints"><header><h1>Prints da tela</h1></header>\n${screen}</div>`
}

/** Tabs only for what has content. The joint result of both sides ("Tela inteira") goes first. */
function tabs(model: ReportModel, prints: boolean): string {
  const found: Tab[] = [
    ...(model.conjuntos ? [{ anchor: 'vista-inteira', name: 'Tela inteira' }] : []),
    ...(hasApi(model)
      ? [
          { anchor: 'vista-geral', name: 'API' },
          { anchor: 'vista-analise', name: 'Análise da API' },
        ]
      : []),
    { anchor: 'vista-tela', name: 'Tela' },
    ...(prints ? [{ anchor: 'vista-prints', name: 'Prints' }] : []),
  ]
  const links = found.map(({ anchor, name }) => `<a href="#${anchor}">${name}</a>`).join('')
  return `<div class="barra"><div><strong>Performance de ${esc(model.produto)}</strong>
<nav class="abas" aria-label="Partes do painel">${links}</nav></div></div>`
}

/** Dashboard of a mission with screen content, with the API views when there are any. */
export function renderScreenPanel(model: ReportModel, telas: ScreenReport): string {
  const prints = pictures(model, telas)
  const api = hasApi(model)
    ? [overviewView(model), analysisView(model), ...ranked(model).map(detailView)]
    : []
  const { conjuntos } = model
  const views = [
    ...(conjuntos ? [wholeView(model, conjuntos)] : []),
    ...api,
    screenOverview(telas, !api.length && !conjuntos),
    ...telas.achados.map(screenDetail),
    prints,
  ]
  const body = `${tabs(model, prints !== '')}<main>
${views.join('\n')}
</main>`
  const style = panelStyle + screenStyle + (conjuntos ? wholeStyle : '')
  return document(`Performance · ${esc(model.produto)}`, style, body)
}
