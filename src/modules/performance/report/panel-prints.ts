import { count, esc, ms } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { anchor, nameOf, ranked, scroll } from './panel-parts.js'
import type { ScreenSlot } from './screens.js'

const slots: [ScreenSlot, string][] = [
  ['antes', 'Antes, na cópia de teste'],
  ['depois', 'Depois, na cópia de teste'],
  ['ambiente_antes', 'Antes'],
  ['ambiente_depois', 'Depois'],
]

/** True when the finding recorded at least one screen. */
export const hasScreens = ({ telas }: ReportFinding) => slots.some(([slot]) => telas[slot])

function figures(finding: ReportFinding): string {
  return slots
    .map(([slot, name]) => {
      const screen = finding.telas[slot]
      if (!screen) return ''
      const { tela, rede } = screen
      const label = tela.local ? name : `${name}, no ambiente ${tela.ambiente}`
      const wait = `${ms(tela.mediana_ms)} de espera (mediana de ${count(tela.visitas.length, 'visita', 'visitas')})`
      const image = `<img src="${esc(rede.dados)}" alt="Aba Network. ${esc(`${label}: ${wait}`)}">`
      const hint =
        '<span class="estreito suave pequeno">A imagem abre à direita, onde está o tempo; role à esquerda para ver o resto.</span>'
      return `<figure><figcaption><strong>${esc(label)}</strong> <span class="suave">${esc(wait)}</span>${hint}</figcaption>${scroll(`Print: ${label}`, image)}</figure>`
    })
    .join('')
}

/** The wait seen on screen. Only a proven finding is said to have dropped. */
function sentence({ telas, situacao }: ReportFinding): string {
  const before = telas.antes?.tela
  const after = telas.depois?.tela
  if (!before || !after) return ''
  const dropped = situacao === 'comprovado' && after.mediana_ms < before.mediana_ms
  return `<p>Na tela ${esc(before.nome)}, a espera ${dropped ? 'caiu' : 'foi'} de ${ms(before.mediana_ms)} para ${ms(after.mediana_ms)}.</p>`
}

function screens(finding: ReportFinding): string {
  const { achado } = finding
  return `<section><h2><a href="#${esc(anchor(achado.id))}">${esc(nameOf(achado))}</a></h2>
${sentence(finding)}<p class="suave">${esc(achado.telas?.uso ?? '')}</p>${figures(finding)}</section>`
}

/** Third view, only when some finding has screens. */
export function printsView(model: ReportModel): string {
  const found = ranked(model).filter(hasScreens)
  if (!found.length) return ''
  const marked = found.some(({ telas }) => slots.some(([slot]) => telas[slot]?.redeOriginal))
  const note = marked
    ? ' O círculo marca o tempo da API e foi acrescentado pelo relatório; o print original está guardado na pasta de evidências.'
    : ''
  return `<div class="vista" id="vista-prints"><header><h1>Prints da tela</h1>
<p class="chamada">Aba Network do navegador (F12). Cada print mostra uma única visita, por isso pode diferir um pouco da mediana.${note}</p></header>
${found.map(screens).join('\n')}</div>`
}
