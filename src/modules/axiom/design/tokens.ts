/** Single source for every visual value. docs/design-system.md documents when to use each one. */
export const dark = {
  canvas: '#0C1315',
  rail: '#090F11',
  panel: '#121C1F',
  raised: '#1A272B',
  line: '#24343A',
  control: '#5F787F',
  text: '#EAF2F1',
  'text-muted': '#9FB2B5',
  action: '#6FE7C6',
  'on-action': '#06231C',
  selected: '#17302C',
  'pass-fill': '#2F7564',
  'pass-text': '#86D3BD',
  'pass-surface': '#15302A',
  'fail-fill': '#F2705F',
  'fail-text': '#FF8A7A',
  'fail-surface': '#3A1F1D',
  'fail-line': '#6B3530',
  'warn-fill': '#F2C166',
  'warn-text': '#F2C166',
  'warn-surface': '#33291A',
  'run-fill': '#8CC4FF',
  'run-text': '#8CC4FF',
  'run-surface': '#17293B',
  'idle-fill': '#5F787F',
} as const

export type ColorToken = keyof typeof dark

export const light: Record<ColorToken, string> = {
  canvas: '#F2F5F4',
  rail: '#E8EEEC',
  panel: '#FFFFFF',
  raised: '#EDF2F0',
  line: '#D5DFDC',
  control: '#768A87',
  text: '#10211F',
  'text-muted': '#4D6360',
  action: '#006B56',
  'on-action': '#FFFFFF',
  selected: '#D3E8E1',
  'pass-fill': '#86C4B3',
  'pass-text': '#1B6B56',
  'pass-surface': '#E1F1EC',
  'fail-fill': '#D2442F',
  'fail-text': '#B02F1F',
  'fail-surface': '#FCEAE6',
  'fail-line': '#EDB9AF',
  'warn-fill': '#D79A1E',
  'warn-text': '#7A5007',
  'warn-surface': '#FAEFD8',
  'run-fill': '#1B5A9C',
  'run-text': '#1B5A9C',
  'run-surface': '#E4EEF9',
  'idle-fill': '#768A87',
}

/** Size and line height in pixels. Every text in the panel uses one of these steps. */
export const typeScale = {
  title: [28, 36],
  heading: [20, 28],
  section: [18, 24],
  item: [16, 24],
  body: [15, 22],
  support: [14, 20],
  label: [13, 18],
} as const

export const weights = { regular: 450, medium: 600, bold: 700 } as const
export const spacing = [4, 8, 12, 16, 20, 24, 32, 48] as const
export const radii = { mark: 3, tag: 6, control: 8, panel: 12 } as const
export const families = {
  ui: "'Hanken Grotesk','Segoe UI',system-ui,sans-serif",
  code: "'JetBrains Mono',Consolas,monospace",
} as const

/** Foreground and background pairs that carry text. Each one must reach 4.5:1 in both themes. */
export const textPairs: readonly (readonly [ColorToken, ColorToken])[] = [
  ['text', 'canvas'],
  ['text', 'rail'],
  ['text', 'panel'],
  ['text', 'raised'],
  ['text', 'fail-surface'],
  ['text', 'warn-surface'],
  ['text', 'pass-surface'],
  ['text', 'run-surface'],
  ['text-muted', 'canvas'],
  ['text-muted', 'rail'],
  ['text-muted', 'panel'],
  ['text-muted', 'raised'],
  ['text-muted', 'selected'],
  ['action', 'canvas'],
  ['action', 'panel'],
  ['action', 'selected'],
  ['on-action', 'action'],
  ['pass-text', 'pass-surface'],
  ['fail-text', 'fail-surface'],
  ['fail-text', 'canvas'],
  ['fail-text', 'panel'],
  ['warn-text', 'warn-surface'],
  ['warn-text', 'panel'],
  ['run-text', 'run-surface'],
  ['run-text', 'panel'],
]

/** Borders and marks that carry meaning without text. Each one must reach 3:1. */
export const shapePairs: readonly (readonly [ColorToken, ColorToken])[] = [
  ['control', 'canvas'],
  ['control', 'panel'],
  ['fail-fill', 'panel'],
  ['run-fill', 'panel'],
  ['idle-fill', 'panel'],
]
