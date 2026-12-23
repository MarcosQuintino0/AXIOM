/** Geometry of the circle, curve and text drawn on a print. Nothing here touches a browser. */

export interface Box {
  x: number
  y: number
  largura: number
  altura: number
}

export interface Point {
  x: number
  y: number
}

/** Brightness of each pixel of a print, row by row. */
export interface Gray {
  largura: number
  altura: number
  pixels: Uint8Array
}

export interface Drawing {
  fonte: number
  traco: number
  elipse: { cx: number; cy: number; rx: number; ry: number }
  /** Start, control and end of the curve; null when only the text fits. */
  curva: [Point, Point, Point] | null
  /** Left end and vertical middle of the text. */
  texto: Point
  /** Background added around the print, so nothing covers it or leaves the image. */
  margem: { esquerda: number; topo: number; direita: number; base: number }
}

/** Width of the DevTools picture that the base sizes were chosen for. */
const BASE_WIDTH = 1100
const EDGE = 4
/** Difference of brightness that separates writing from background and row stripes. */
const CONTRAST = 20

/** Size of the text for a print of this width, in its pixels. */
export const fontSize = (width: number): number =>
  Math.max(12, Math.round((17 * width) / BASE_WIDTH))

function contrasts(gray: Gray, column: number, row: number): boolean {
  const at = row * gray.largura + column
  return Math.abs(gray.pixels[at]! - gray.pixels[at - 1]!) > CONTRAST
}

/** A column edge seen in nearly every row around the box is a grid line, not writing. */
function isGridLine(gray: Gray, column: number, rows: [number, number]): boolean {
  let found = 0
  for (let row = rows[0]; row < rows[1]; row++) if (contrasts(gray, column, row)) found++
  return found >= (rows[1] - rows[0]) * 0.9
}

/** True when the column changes brightness somewhere between these rows. */
function isWritten(gray: Gray, column: number, rows: [number, number]): boolean {
  for (let row = rows[0]; row < rows[1]; row++) if (contrasts(gray, column, row)) return true
  return false
}

/** True when the box is inside the image and holds nothing but background and grid lines. */
export function isFree(gray: Gray, box: Box, reach: number): boolean {
  const left = Math.floor(box.x)
  const top = Math.floor(box.y)
  const right = Math.ceil(box.x + box.largura)
  const bottom = Math.ceil(box.y + box.altura)
  if (left < 1 || top < 0 || right > gray.largura || bottom > gray.altura) return false
  const around: [number, number] = [Math.max(0, top - reach), Math.min(gray.altura, bottom + reach)]
  for (let column = left; column < right; column++)
    if (isWritten(gray, column, [top, bottom]) && !isGridLine(gray, column, around)) return false
  return true
}

interface Shape {
  fonte: number
  traco: number
  elipse: Drawing['elipse']
  texto: number
}

function shapeFor(width: number, mark: Box, textWidth: number): Shape {
  const fonte = fontSize(width)
  return {
    fonte,
    traco: Math.max(2, Math.round(fonte / 8)),
    elipse: {
      cx: mark.x + mark.largura / 2,
      cy: mark.y + mark.altura / 2,
      rx: mark.largura * 0.68 + fonte * 0.4,
      ry: mark.altura * 0.68 + fonte * 0.2,
    },
    texto: textWidth,
  }
}

/** One place for the text: to a side of the circle (-1 left, 1 right) and below it. */
function placeAt(shape: Shape, side: -1 | 1, gap: number, middle: number) {
  const { cx, cy, rx, ry } = shape.elipse
  const start = { x: cx + side * rx * 0.9, y: cy + ry * 0.44 }
  const near = start.x + side * gap
  const texto = { x: side < 0 ? near - shape.texto : near, y: middle }
  const curva: [Point, Point, Point] = [
    start,
    { x: start.x + side * shape.fonte * 0.4, y: middle },
    { x: near - side * shape.fonte * 0.5, y: middle },
  ]
  return { texto, curva }
}

/**
 * The text, its whole line across the print and the points along the curve, as boxes that must be
 * free: a text on the line of another request would read as its label.
 */
function occupied(shape: Shape, place: ReturnType<typeof placeAt>, width: number): Box[] {
  const [a, b, c] = place.curva
  const line = { y: place.texto.y - shape.fonte * 0.75, altura: shape.fonte * 1.5 }
  const boxes = [
    { ...line, x: place.texto.x - EDGE, largura: shape.texto + EDGE * 2 },
    { ...line, x: 1, largura: width - 2 },
  ]
  const half = shape.traco
  for (let step = 0.25; step <= 1; step += 0.125) {
    const rest = 1 - step
    const column = rest * rest * a.x + 2 * rest * step * b.x + step * step * c.x
    const row = rest * rest * a.y + 2 * rest * step * b.y + step * step * c.y
    boxes.push({ x: column - half, y: row - half, largura: half * 2, altura: half * 2 })
  }
  return boxes
}

/** Places to try, from the closest below the circle down, the left side first. */
function candidates(shape: Shape, height: number): ReturnType<typeof placeAt>[] {
  const { fonte, elipse } = shape
  const first = elipse.cy + elipse.ry + fonte * 1.4
  const rows = Math.max(0, Math.ceil((height - first) / (fonte / 2)))
  return Array.from({ length: rows }, (_, row) => first + (row * fonte) / 2).flatMap((middle) =>
    ([-1, 1] as const).flatMap((side) =>
      [3.5, 7, 12].map((gap) => placeAt(shape, side, gap * fonte, middle)),
    ),
  )
}

function freePlace(gray: Gray, shape: Shape): ReturnType<typeof placeAt> | undefined {
  return candidates(shape, gray.altura).find((place) =>
    occupied(shape, place, gray.largura).every((box) => isFree(gray, box, shape.fonte)),
  )
}

function margins(gray: Gray, { elipse, traco }: Shape): Drawing['margem'] {
  const over = (value: number) => Math.max(0, Math.ceil(value + traco))
  return {
    esquerda: over(elipse.rx - elipse.cx),
    topo: over(elipse.ry - elipse.cy),
    direita: over(elipse.cx + elipse.rx - gray.largura),
    base: over(elipse.cy + elipse.ry - gray.altura),
  }
}

/** With no free area, the text goes to a new strip under the print, without a curve. */
function inStrip(gray: Gray, shape: Shape, margem: Drawing['margem']): Drawing {
  const { fonte, elipse, texto } = shape
  const rightmost = gray.largura - texto - EDGE
  const x = Math.max(EDGE, Math.min(elipse.cx + elipse.rx - texto, rightmost))
  const y = gray.altura + margem.base + fonte * 1.2
  return {
    ...shape,
    curva: null,
    texto: { x, y },
    margem: {
      ...margem,
      direita: Math.max(margem.direita, Math.ceil(x + texto + EDGE - gray.largura)),
      base: margem.base + Math.ceil(fonte * 2.4),
    },
  }
}

/** Where to draw, in pixels of the print; the margin shifts everything when it is painted. */
export function layout(gray: Gray, mark: Box, textWidth: number): Drawing {
  const shape = shapeFor(gray.largura, mark, textWidth)
  const margem = margins(gray, shape)
  const place = freePlace(gray, shape)
  if (!place) return inStrip(gray, shape, margem)
  return { ...shape, curva: place.curva, texto: place.texto, margem }
}
