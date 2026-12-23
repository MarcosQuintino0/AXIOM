/** Name of an icon in the report sprite. */
export type IconName =
  | 'arrow'
  | 'chevron'
  | 'cube'
  | 'check'
  | 'minus'
  | 'cross'
  | 'question'
  | 'plus'
  | 'approx'
  | 'slash'
  | 'dots'
  | 'dash'
  | 'sun'
  | 'moon'
  | 'system'
  | 'link'
  | 'alert'
  | 'clock'

const ring = '<circle cx="10" cy="10" r="7.2"/>'

const shapes: Record<IconName, string> = {
  arrow: '<path d="M3.5 10h13M11.5 5l5 5-5 5"/>',
  chevron: '<path d="M7.5 4.5 13 10l-5.500 5.500"/>',
  cube: '<path d="M10 2.5 16.5 6.200v7.600L10 17.500l-6.500-3.700V6.200zM3.500 6.200 10 10l6.500-3.800M10 10v7.500"/>',
  check: '<path d="m4 10.5 4 4 8-9"/>',
  minus: `${ring}<path d="M6.5 10h7"/>`,
  cross: '<path d="m5 5 10 10M15 5 5 15"/>',
  question: `${ring}<path d="M7.8 8a2.2 2.2 0 1 1 3.2 2c-.7.400-1 .800-1 1.600M10 14.100v.010"/>`,
  plus: '<path d="M10 4v12M4 10h12"/>',
  approx:
    '<path d="M3 8c2.300-2.700 4.700-2.700 7 0s4.700 2.700 7 0M3 13c2.300-2.700 4.700-2.700 7 0s4.700 2.700 7 0"/>',
  slash: `${ring}<path d="m5 15 10-10"/>`,
  dots: '<circle cx="10" cy="10" r="7.2" stroke-dasharray="1.800 3.850"/>',
  dash: '<path d="M6.5 10h7"/>',
  sun:
    '<circle cx="10" cy="10" r="3.4"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2' +
    'M4.300 4.300l1.400 1.400M14.300 14.300l1.400 1.400M15.700 4.300l-1.400 1.400M5.700 14.300l-1.400 1.400"/>',
  moon: '<path d="M16.500 12.200A7 7 0 0 1 7.800 3.500a7 7 0 1 0 8.700 8.700z"/>',
  system: '<rect x="2.5" y="3.5" width="15" height="10" rx="1.5"/><path d="M7 17h6M10 13.500V17"/>',
  link:
    '<path d="M8.500 11.500a3 3 0 0 0 4.200 0l3-3a3 3 0 0 0-4.200-4.200l-1 1' +
    'M11.500 8.500a3 3 0 0 0-4.200 0l-3 3a3 3 0 0 0 4.200 4.200l1-1"/>',
  alert: '<path d="M10 3 18 16.500H2zM10 8v4M10 14.300v.010"/>',
  clock: `${ring}<path d="M10 6v4l2.800 1.800"/>`,
}

const stroke =
  'fill="none" stroke="currentColor" stroke-width="1.6" ' +
  'stroke-linecap="round" stroke-linejoin="round"'

/** Decorative reference to a sprite symbol. The meaning must be in the text next to it. */
export function icon(name: IconName): string {
  return `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`
}

/** Symbol definitions for every icon. It goes once in the page. */
export function sprite(): string {
  const symbols = Object.entries(shapes).map(
    ([name, shape]) => `<symbol id="i-${name}" viewBox="0 0 20 20" ${stroke}>${shape}</symbol>`,
  )
  return `<svg class="sprite" aria-hidden="true" focusable="false">${symbols.join('')}</svg>`
}
