const paths = {
  cart: 'M2 4h3l3 12h11l3-9H6 M9 20h.1m9.9 0h.1',
  people:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4q6 3 0 6m2 4q4 1 4 6',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 4l9 5',
  wallet:
    'M20 9V6H4q-2 0-2 2v10q0 2 2 2h16v-4 M20 10h-5a3 3 0 0 0 0 6h6v-6z M4 6l12-4 1 4 M16 13h.1',
  chart: 'M3 3v18h18 M8 16v-5m5 5V5m5 11V8',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  frontend: 'M3 4h18v13H3z M8 21h8 M12 17v4',
  backend: 'M3 3h18v7H3z M3 14h18v7H3z M7 6.5h1 M7 17.5h1',
  yes: 'M5 12l5 5L20 7',
  no: 'M6 6l12 12M6 18L18 6',
  missing: 'M5 12h14',
  info: 'M12 16v-5m0-4h.1 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
} as const

const moduleIcons = new Map<string, keyof typeof paths>([
  ['pedidos', 'cart'],
  ['clientes', 'people'],
  ['estoque', 'box'],
  ['financeiro', 'wallet'],
  ['relatórios', 'chart'],
])

export const logo =
  '<svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32"><path d="M16 2a13 13 0 1 0 9.2 22.2L30 29" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><rect x="10" y="13" width="4" height="8" rx="1.5" fill="currentColor"/><rect x="17" y="9" width="4" height="12" rx="1.5" fill="currentColor"/><rect x="24" y="4" width="4" height="13" rx="1.5" fill="currentColor"/></svg>'

/** Use the approved icon set without introducing images or external resources. */
export function icon(name: keyof typeof paths): string {
  return `<svg class="ic" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="${paths[name]}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

/** Use the generic module icon for names without an equivalent in the reference design. */
export function moduleIcon(name: string): string {
  return icon(moduleIcons.get(name.toLowerCase()) ?? 'grid')
}
