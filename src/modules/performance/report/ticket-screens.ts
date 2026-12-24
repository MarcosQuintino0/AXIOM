import { count, ms } from './format.js'
import type { ReportFinding } from './model.js'
import type { Screen, ScreenSlot } from './screens.js'
import { type Block, paragraph, type Picture, title } from './ticket-blocks.js'

const moments: Record<ScreenSlot, string> = {
  antes: 'antes',
  depois: 'depois',
  ambiente_antes: 'antes',
  ambiente_depois: 'depois',
}

const place = (screen: Screen) =>
  screen.tela.local ? 'na cópia de teste' : `no ambiente ${screen.tela.ambiente}`

/** One of the two prints of a screen, with its file next to the ticket. */
function picture(
  finding: ReportFinding,
  slot: ScreenSlot,
  screen: Screen,
  kind: 'tela' | 'rede',
): Picture {
  const image = kind === 'tela' ? screen.captura : screen.rede
  const visit = screen.tela.visitas[screen.tela.visita_da_imagem]
  const what = kind === 'tela' ? `Tela ${screen.tela.nome}` : 'Aba Network (F12)'
  const label = `${what}, ${moments[slot]}, ${place(screen)}`
  const time = kind === 'rede' && visit ? `: ${ms(visit.tempo_ms)} nesta visita` : ''
  const name = `imagens/${finding.achado.id}-${slot.replace('_', '-')}-${kind}`
  const source = kind === 'rede' ? screen.redeOriginal : undefined
  const original = source && {
    arquivo: `${name}-original.${source.extensao}`,
    dados: source.dados,
  }
  const added = original ? ` O círculo é nosso; o print original está em ${original.arquivo}.` : ''
  return {
    arquivo: `${name}.${image.extensao}`,
    dados: image.dados,
    alt: label,
    legenda: `${label}${time}.${added}`,
    ...(original ? { original } : {}),
  }
}

const prints = (itens: Picture[]): Block => ({ tipo: 'imagens', itens })

const waited = (screen: Screen) =>
  `o navegador esperou ${ms(screen.tela.mediana_ms)} por esta API (mediana de ${count(screen.tela.visitas.length, 'visita', 'visitas')})`

function screenBefore(finding: ReportFinding, slot: ScreenSlot): Block[] {
  const screen = finding.telas[slot]
  if (!screen) return []
  const where = screen.tela.local ? 'Na cópia de teste' : `No ambiente ${screen.tela.ambiente}`
  return [
    paragraph(`${where}, ao abrir a tela, ${waited(screen)}.`),
    prints([picture(finding, slot, screen, 'tela'), picture(finding, slot, screen, 'rede')]),
  ]
}

/** Where the user meets the API and what the browser waited before the change. */
export function screenSummary(finding: ReportFinding): Block[] {
  const uses = finding.achado.telas
  if (!uses) return []
  return [
    paragraph(uses.uso),
    ...screenBefore(finding, 'antes'),
    ...screenBefore(finding, 'ambiente_antes'),
  ]
}

/** The same screen after the change; the print of before is already in the summary. */
export function screenResult(finding: ReportFinding): Block[] {
  const { antes, depois } = finding.telas
  if (!depois) return []
  const changed = antes
    ? `o tempo desta API foi de ${ms(antes.tela.mediana_ms)} para ${ms(depois.tela.mediana_ms)} (mediana das visitas)`
    : waited(depois)
  return [
    paragraph(`Na tela da cópia de teste, ${changed}.`),
    prints([picture(finding, 'depois', depois, 'rede')]),
  ]
}

/** Prints still to be taken. This is QA work, so it is told in the dashboard, not in the ticket. */
export function pendingScreens({ achado, telas }: ReportFinding): string[] {
  const { antes, depois, ambiente_antes: before, ambiente_depois: after } = telas
  return [
    ...(achado.telas ? [] : ['Nenhuma tela foi registrada para esta API.']),
    ...(achado.telas && !antes && !before ? ['Falta o print da tela antes da mudança.'] : []),
    ...(antes && !depois ? ['Falta registrar a tela da cópia depois da mudança.'] : []),
    ...(before && !after
      ? [`Falta confirmar no ${before.tela.ambiente} depois que a mudança for publicada lá.`]
      : []),
  ]
}

/** Confirmation in the shared test environment, when it was recorded. */
export function environmentResult(finding: ReportFinding): Block[] {
  const { ambiente_antes: before, ambiente_depois: after } = finding.telas
  if (!after) return []
  const name = after.tela.ambiente
  const values = before
    ? `a tela esperava ${ms(before.tela.mediana_ms)} antes e ${ms(after.tela.mediana_ms)} depois da publicação`
    : `depois da publicação a tela esperou ${ms(after.tela.mediana_ms)}`
  const worse = before && after.tela.mediana_ms >= before.tela.mediana_ms
  const warning = worse ? ' O ganho não apareceu neste ambiente.' : ''
  return [
    title(3, `O que a tela mostrou no ${name}`),
    paragraph(
      `No ${name}, ${values} (mediana das visitas). São poucas visitas, então trate como sinal, não como medição.${warning}`,
    ),
    prints([picture(finding, 'ambiente_depois', after, 'rede')]),
  ]
}
