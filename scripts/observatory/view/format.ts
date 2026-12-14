/** Treat all catalog, source and measurement fields as text, including attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const formatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** Show fractions consistently in the chart, comparison text and table. */
export function numberLabel(value: number): string {
  return formatter.format(value)
}

/** Preserve the reporting day from a stored ISO timestamp, independently of the host time zone. */
export function day(value: string): string {
  return escapeHtml(value.slice(0, 10).split('-').reverse().join('/'))
}

const icons = {
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  check: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM8 12l3 3 5-6',
  map: 'M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4',
  grid: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  brand: 'M4 16V9m6 10V5m6 11V8m5 5v-2',
  search: 'M18 10a7.5 7.5 0 1 0-15 0a7.5 7.5 0 0 0 15 0Zm-2.2 5.5L21 21',
  skills: 'm12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  engineering: 'm8 5-6 7 6 7m8-14 6 7-6 7m-2-16-4 18',
  scope: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-5 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  tests:
    'M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3M8 2h8v4H8Zm0 11 3 3 5-6',
  calendar: 'M3 5h18v16H3ZM7 3v4m10-4v4M3 10h18',
  history: 'M4 12a8 8 0 1 1 2.2 5.5M4 7v5h5m3-5v5l4 2',
  trend: 'M3 3v18h18M6 15l5-5 3 3 7-8m-6 0h6v6',
  alert: 'M12 3 2 21h20ZM12 10v4m0 3v.1',
}

/** Use only local, static SVG paths. Visible text next to every icon carries its meaning. */
export function icon(name: keyof typeof icons): string {
  return `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${icons[name]}"/></svg>`
}
