import type { Locator } from 'playwright'

type Rgb = [number, number, number]

interface StyleLayer {
  hidden: boolean
  blended: boolean
  hasImage: boolean
  background: string
}

// Playwright serializes this function. Capture every fact in the same frame without
// reading text, input values or image URLs or depending on any module-level helpers.
function captureElement(element: Element) {
  const style = getComputedStyle(element)
  const box = element.getBoundingClientRect()
  const layers: StyleLayer[] = []
  for (let node: Element | null = element; node; node = node.parentElement) {
    const css = getComputedStyle(node)
    layers.push({
      hidden: css.opacity === '0' || css.display === 'none',
      blended: css.opacity !== '1' || css.filter !== 'none' || css.mixBlendMode !== 'normal',
      hasImage: css.backgroundImage !== 'none',
      background: css.backgroundColor,
    })
  }
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  return {
    layers,
    focus: document.activeElement === element,
    tabIndex:
      'tabIndex' in element && typeof element.tabIndex === 'number' ? element.tabIndex : undefined,
    disabled: element.matches(':disabled,[aria-disabled="true"]'),
    fontPx: parseFloat(style.fontSize),
    color: style.color,
    visibility: style.visibility,
    width: box.width,
    height: box.height,
    viewport: { width: innerWidth, height: innerHeight },
    bounds: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
    center: { x, y, receivesPointer: element.contains(document.elementFromPoint(x, y)) },
    overflowX: style.overflowX,
    overflowY: style.overflowY,
    excessX: element.scrollWidth - element.clientWidth,
    excessY: element.scrollHeight - element.clientHeight,
  }
}

type ElementSnapshot = ReturnType<typeof captureElement>

function rgb(value: string): Rgb | undefined {
  const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : undefined
}

function linear(value: number) {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function luminance([red, green, blue]: Rgb) {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

function backgroundColor(layers: StyleLayer[]): Rgb | undefined {
  // Blending affects the entire subtree, but images behind a solid fill are invisible.
  if (layers.some((layer) => layer.blended)) return
  for (const layer of layers) {
    if (layer.hasImage) return
    if (layer.background !== 'rgba(0, 0, 0, 0)') return rgb(layer.background)
  }
  return undefined
}

function colorContrast({ color, layers }: ElementSnapshot) {
  const foreground = rgb(color)
  const background = backgroundColor(layers)
  if (!foreground || !background) return null
  const front = luminance(foreground)
  const back = luminance(background)
  const darker = Math.min(front, back)
  const lighter = Math.max(front, back)
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(3))
}

function geometry(
  { viewport, bounds, center, overflowX, overflowY, excessX, excessY }: ElementSnapshot,
  visible: boolean,
) {
  const inView =
    center.x >= 0 && center.x < viewport.width && center.y >= 0 && center.y < viewport.height
  return {
    centerReceivesPointer: inView ? visible && center.receivesPointer : null,
    clippedX: excessX > 1 && ['hidden', 'clip'].includes(overflowX),
    clippedY: excessY > 1 && ['hidden', 'clip'].includes(overflowY),
    outsideViewport:
      bounds.left < 0 ||
      bounds.right > viewport.width ||
      bounds.top < 0 ||
      bounds.bottom > viewport.height,
  }
}

/** Measure visibility, geometry and focus in a single DOM read. Uncertain contrast stays null. */
export async function inspect(locator: Locator, timeout: number) {
  const snapshot = await locator.evaluate(captureElement, undefined, { timeout })
  const { focus, tabIndex, disabled, fontPx, width, height, layers, visibility } = snapshot
  const visible =
    !layers.some((layer) => layer.hidden) && visibility === 'visible' && width > 0 && height > 0
  return {
    visible,
    focus,
    tabIndex,
    disabled,
    fontPx,
    contrast: colorContrast(snapshot),
    width,
    height,
    ...geometry(snapshot, visible),
  }
}
