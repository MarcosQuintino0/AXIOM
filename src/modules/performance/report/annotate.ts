import type { Browser, Page } from 'playwright'

import { ms } from './format.js'
import { inspectPrint, paintPrint } from './mark-draw.js'
import { fontSize, layout } from './mark-layout.js'
import type { ReportModel, Status } from './model.js'
import { launchBrowser } from './pdf.js'
import {
  sameCall,
  type Screen,
  type ScreenImage,
  type Screens,
  type ScreenSlot,
} from './screens.js'

const AMBER = '#ffb020'
const GREEN = '#3ee0b0'

const pictured = (screen: Screen) =>
  Math.round(screen.tela.visitas[screen.tela.visita_da_imagem]!.tempo_ms)

/**
 * Text beside the circle: the time of the pictured visit. A gain is only written for a proven
 * finding, after the change, against the print of before of the same call and place.
 */
export function markLabel(
  screens: Screens,
  slot: ScreenSlot,
  situacao: Status,
): { texto: string; cor: string } {
  const screen = screens[slot]!
  const time = pictured(screen)
  if (slot === 'antes' || slot === 'ambiente_antes')
    return { texto: `Antes: ${ms(time)}`, cor: AMBER }
  const before = screens[slot === 'depois' ? 'antes' : 'ambiente_antes']
  const comparable =
    situacao === 'comprovado' &&
    before !== undefined &&
    before.tela.local === screen.tela.local &&
    before.tela.ambiente === screen.tela.ambiente &&
    sameCall(before.tela, screen.tela)
  const gain = comparable ? pictured(before) - time : 0
  return gain > 0
    ? { texto: `Depois: ${ms(time)}, ${ms(gain)} a menos`, cor: GREEN }
    : { texto: `Depois: ${ms(time)}`, cor: AMBER }
}

async function markImage(
  page: Page,
  screen: Screen,
  label: { texto: string; cor: string },
): Promise<ScreenImage> {
  const { dados, largura } = screen.rede
  const input = { dados, texto: label.texto, fonte: fontSize(largura) }
  const { gray, textWidth } = await inspectPrint(page, input)
  const drawing = layout(gray, screen.tela.marca!, textWidth)
  const { margem } = drawing
  return {
    dados: await paintPrint(page, { dados, ...label, drawing }),
    extensao: 'png',
    largura: gray.largura + margem.esquerda + margem.direita,
    altura: gray.altura + margem.topo + margem.base,
  }
}

interface Pending {
  screens: Screens
  slot: ScreenSlot
  id: string
  situacao: Status
}

const reason = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''

const warning = (what: string, error: unknown) =>
  `${what} saiu sem o círculo sobre o tempo; o print original foi usado. Motivo: ${reason(error)}`

async function markAll(browser: Browser, pending: Pending[]): Promise<string[]> {
  const context = await browser.newContext({ offline: true })
  const page = await context.newPage()
  const warnings: string[] = []
  for (const { screens, slot, id, situacao } of pending) {
    const screen = screens[slot]!
    try {
      const rede = await markImage(page, screen, markLabel(screens, slot, situacao))
      screens[slot] = { ...screen, rede, redeOriginal: screen.rede }
    } catch (error) {
      warnings.push(warning(`O print da tela "${screen.tela.id}" (${id})`, error))
    }
  }
  return warnings
}

/**
 * Replace each Network print that has a mark by a copy with the time circled. The circle is only
 * a pointer, so a failure keeps the original print and returns a warning instead of stopping.
 */
export async function markScreens(
  model: ReportModel,
  launch: () => Promise<Browser> = () => launchBrowser(),
): Promise<string[]> {
  const pending: Pending[] = model.achados.flatMap(({ telas, achado, situacao }) =>
    (Object.keys(telas) as ScreenSlot[])
      .filter((slot) => telas[slot]?.tela.marca)
      .map((slot) => ({ screens: telas, slot, id: achado.id, situacao })),
  )
  if (!pending.length) return []
  let browser: Browser | undefined
  try {
    browser = await launch()
    return await markAll(browser, pending)
  } catch (error) {
    return [warning('Os prints', error)]
  } finally {
    await browser?.close()
  }
}
