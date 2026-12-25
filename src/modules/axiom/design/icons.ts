const paths = {
  grid: 'M4 4h7v7H4zM13.500 4h6.500v7h-6.500zM4 13.500h7V20H4zM13.500 13.500h6.500V20h-6.500z',
  list: 'M4 6.500l1.500 1.500L8.500 5M12 6.500h8M4 16.500l1.500 1.500 3-3M12 16.500h8',
  layers: 'M12 4l8.500 4.500L12 13 3.500 8.500zM3.500 13L12 17.500 20.500 13',
  clock: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16M12 8v4.500l3 2',
  search: 'M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13M15.500 15.500L20 20',
  term: 'M3.500 5h17v14h-17zM7 9.500l3 2.500-3 2.500M13 15h4',
  doc: 'M6 3.500h8l4 4v13H6zM9.500 11.500h5M9.500 15.500h5',
  branch:
    'M7 8v8M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M7 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 8c0 4-6 4-10 6',
  plug: 'M9 4v4M15 4v4M6.500 8h11v3a5.500 5.500 0 0 1-11 0zM12 16.500V20',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  x: 'M7 7l10 10M17 7L7 17',
  ask: 'M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.100-1.500 2.400M12 17.500v.2',
  play: 'M8 5.500v13l10-6.500z',
  pause: 'M9 6v12M15 6v12',
  sync: 'M19 8a8 8 0 0 0-14.500 2M4.500 5.500V10H9M5 16a8 8 0 0 0 14.500-2M19.500 18.500V14H15',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400',
  moon: 'M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  down: 'M12 4v11M7 10.500l5 5 5-5M5 20h14',
  lock: 'M6.500 11h11v8.500h-11zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  dash: 'M7 12h10',
  menu: 'M4 6.500h16M4 12h16M4 17.500h16',
  api: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  web: 'M3.500 5h17v14h-17zM3.500 9h17',
  jobs: 'M4 7h11M4 12h16M4 17h8M18 5v4',
  perf: 'M4 17a8 8 0 1 1 16 0M12 17l4-5',
  a11y: 'M12 3.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3M5 9l7 1.500L19 9M12 10.500V14l-3 6M12 14l3 6',
  shield: 'M12 3.500l7.500 3v5c0 4.500-3 7.500-7.500 9-4.500-1.500-7.500-4.500-7.500-9v-5z',
  flask:
    'M9.500 4h5M10.500 4v5.500L5.500 18a1.500 1.500 0 0 0 1.300 2h10.400a1.500 1.500 0 0 0 1.300-2l-5-8.500V4M8 14.500h8',
  warn: 'M12 4.500L20.500 19h-17zM12 10v4M12 16.500v.2',
} as const

export type IconName = keyof typeof paths

/** Decorative line icon that inherits the text colour. Callers provide the accessible name. */
export function icon(name: IconName, size = 18) {
  return `<svg class="icon icon-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}
