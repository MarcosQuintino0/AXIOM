import type { Locator } from 'playwright'

/** Measures visible geometry, focus and color contrast for one element. Complex backgrounds yield a null contrast. */
export async function inspect(locator: Locator, timeout: number) {
  return locator.evaluate(
    (element) => {
      const style = getComputedStyle(element)
      const box = element.getBoundingClientRect()
      const color = {
        rgb(value: string): [number, number, number] | undefined {
          const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)
          return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : undefined
        },
        linear(value: number) {
          const channel = value / 255
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        },
        luminance([red, green, blue]: [number, number, number]) {
          return (
            0.2126 * this.linear(red) + 0.7152 * this.linear(green) + 0.0722 * this.linear(blue)
          )
        },
      }

      let background: ReturnType<typeof color.rgb>
      let complex = false
      let hidden = false
      for (let node: Element | null = element; node; node = node.parentElement) {
        const css = getComputedStyle(node)
        if (css.opacity === '0' || css.display === 'none') hidden = true
        if (css.opacity !== '1' || css.filter !== 'none' || css.mixBlendMode !== 'normal')
          complex = true
        if (!background) {
          if (css.backgroundImage !== 'none') complex = true
          if (css.backgroundColor !== 'rgba(0, 0, 0, 0)') {
            background = color.rgb(css.backgroundColor)
            if (!background) complex = true
          }
        }
      }

      const foreground = color.rgb(style.color)
      let contrast = null
      if (!complex && foreground && background) {
        const foregroundLuminance = color.luminance(foreground)
        const backgroundLuminance = color.luminance(background)
        const darker = Math.min(foregroundLuminance, backgroundLuminance)
        const lighter = Math.max(foregroundLuminance, backgroundLuminance)
        contrast = Number(((lighter + 0.05) / (darker + 0.05)).toFixed(3))
      }

      const visible = !hidden && style.visibility === 'visible' && box.width > 0 && box.height > 0
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      const over = document.elementFromPoint(x, y)
      const inView = x >= 0 && x < innerWidth && y >= 0 && y < innerHeight
      const tabIndex =
        'tabIndex' in element && typeof element.tabIndex === 'number' ? element.tabIndex : undefined
      return {
        visible,
        focus: document.activeElement === element,
        tabIndex,
        disabled: element.matches(':disabled,[aria-disabled="true"]'),
        fontPx: parseFloat(style.fontSize),
        contrast,
        width: box.width,
        height: box.height,
        centerReceivesPointer: inView ? visible && element.contains(over) : null,
        clippedX:
          element.scrollWidth > element.clientWidth + 1 &&
          ['hidden', 'clip'].includes(style.overflowX),
        clippedY:
          element.scrollHeight > element.clientHeight + 1 &&
          ['hidden', 'clip'].includes(style.overflowY),
        outsideViewport:
          box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight,
      }
    },
    undefined,
    { timeout },
  )
}
