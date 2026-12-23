const lines = 33

/** Interpolate the two cubic curves from the Penpot highlight, in its own coordinate space. */
function path(index: number) {
  const fraction = index / (lines - 1)
  const point = (x: number, y: number) => `${x},${(29 + y).toFixed(2)}`
  const start = point(0, 85 - 10 * fraction)
  const first = [
    point(90, 211 - 275 * fraction),
    point(137, -54 + 200 * fraction),
    point(218, 41 + 107 * fraction),
  ]
  const second = [
    point(272, 107 + 54 * fraction),
    point(323, -92 + 305 * fraction),
    point(411, 14 + 148 * fraction),
  ]
  const strong = index % 5 === 0
  const tint = fraction < 0.56 ? '#A4D2FF' : '#B5ADFF'
  return (
    `<path d="M${start}C${first.join(' ')}C${second.join(' ')}" stroke="${strong ? '#E6FEFF' : tint}" ` +
    `stroke-width="${strong ? 1.5 : 1.05}"/>`
  )
}

const art =
  '<svg class="waves" viewBox="0 0 411 238" preserveAspectRatio="xMaxYMid meet" ' +
  'aria-hidden="true" focusable="false" fill="none" stroke-opacity="0.78">' +
  `${Array.from({ length: lines }, (_, index) => path(index)).join('')}</svg>`

/** Decorative line art computed once when the module loads. */
export function waves(): string {
  return art
}
