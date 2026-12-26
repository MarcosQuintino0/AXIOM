/** Colours of the fictional product. They never come from the AXIOM panel. */
export const productColors = {
  canvas: '#f3f6f4',
  surface: '#ffffff',
  text: '#17231d',
  muted: '#52645a',
  label: '#3a4b42',
  brand: '#0c5a3e',
  onBrand: '#ffffff',
  onBrandMuted: '#d3eadf',
  border: '#d5dfd9',
  divider: '#e6ece9',
  fieldBorder: '#93a69b',
  focus: '#f0a202',
  danger: '#a5281b',
  disabled: '#6b7a72',
  paidSurface: '#d9f0e4',
  paidText: '#0a4a33',
  cancelledSurface: '#fbe0dc',
  cancelledText: '#7f1d13',
  failure: '#8c2015',
} as const

/** Colours of what the recording draws over the product. */
export const captionColors = {
  surface: '#111b17',
  text: '#ffffff',
  detail: '#d5e0da',
  neutral: '#7fd1ae',
  good: '#7fd1ae',
  bad: '#ff9d8f',
  unsure: '#f5c15c',
  /** Marks a repetition, so that nobody takes it for the first execution. */
  repeat: '#f5c15c',
  target: '#f0a202',
  /** The same colour as `target`, partly transparent. */
  point: '#f0a2028c',
} as const

/** Height of the caption, reserved at the top of every page, in pixels. */
export const captionHeight = 142
