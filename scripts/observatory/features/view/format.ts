import { escapeHtml } from '../../view/format.js'
import type { Feature } from '../types.js'

const icons = {
  tree: 'M9 3h6v6H9zM2 16h6v5H2zm14 0h6v5h-6zM12 9v3M5 16v-4h14v4',
  journey:
    'M5 8a2.5 2.5 0 1 1 0-5 2.5 2.5 0 1 1 0 5m14 13a2.5 2.5 0 1 1 0-5 2.5 2.5 0 1 1 0 5M8 5.5h8a3.25 3.25 0 1 1 0 6.5H8a3.25 3.25 0 1 0 0 6.5h8',
  connections:
    'M9 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0ZM20 5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Zm0 14a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0ZM9 11l6-5M9 13l6 5',
  decisions: 'M9 18v-2a7 7 0 1 1 6 0v2zm0 3h6M12 10v4m-3-5 3 2 3-2',
  revision:
    'M6 8a3 3 0 1 1 0-6 3 3 0 1 1 0 6M6 22a3 3 0 1 1 0-6 3 3 0 1 1 0 6M18 10a3 3 0 1 1 0-6 3 3 0 1 1 0 6M6 16V8m12 2q0 4-5 4H9q-3 0-3 3',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2.5 5.5L8 16l2.5-5.5z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7.5 12l3 3 6-6',
  shield: 'M12 2 3.5 5.5v5Q4 18 12 22q8-4 8.5-11.5v-5zM8.5 11.5l2.5 2.6 4.8-5',
  growth: 'M3 18l6-6 4 3 8-10M14 5h7v7',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-5 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  plan: 'm2 5 1.5 1.5L6 4M9 5h13M2 11l1.5 1.5L6 10m3 1h13M2 17l1.5 1.5L6 16m3 1h13',
  compare: 'M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4',
  usage: 'M4 16V9m6 10V5m6 11V8m5 5v-2',
  document: 'M5 2h10l5 5v15H5zM14 2v6h6M8 12h8m-8 5h8',
  retest: 'M4 12a8 8 0 1 1 2.2 5.5M4 7v5h5m3-5v4l4 3',
  bolt: 'M13 2 3 14h8l-1 8L21 9h-8z',
  layers: 'm12 2 10 5-10 5L2 7zm-10 9 10 5 10-5M2 16l10 5 10-5',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  chevron: 'm6 9 6 6 6-6',
  tool: 'M14 6a5 5 0 0 0-5 6l-6 6a2.1 2.1 0 0 0 3 3l6-6a5 5 0 0 0 6-6l-3 3-3-3 3-3z',
}

type Icon = keyof typeof icons

const areaIcons = new Map<string, Icon>([
  ['Planejar', 'compass'],
  ['Investigar', 'search'],
  ['Validar', 'check'],
  ['Prevenir regressões', 'shield'],
  ['Evoluir o projeto', 'growth'],
])

const skillIcons = new Map<string, Icon>([
  ['qa-inteligencia', 'map'],
  ['qa-impacto', 'target'],
  ['qa-planejar', 'plan'],
  ['qa-coordenar', 'connections'],
  ['qa-explorar', 'journey'],
  ['qa-comparar', 'compare'],
  ['qa-metricas', 'usage'],
  ['qa-reportar', 'document'],
  ['qa-retestar', 'retest'],
  ['qa-automatizar', 'bolt'],
  ['qa-regressao', 'layers'],
  ['qa-release-notes', 'document'],
  ['qa-arquitetura', 'tree'],
  ['qa-desenvolver', 'code'],
])

/** Render a decorative icon from paths owned by this dashboard. */
export function featureIcon(name: Icon): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
}

/** Keep the dark sketch's mark inline so it survives offline viewing. */
export function brandMark(): string {
  return `<svg aria-hidden="true" viewBox="0 0 44 44" width="32" height="32" fill="none" stroke="currentColor" stroke-width="4.3" stroke-linecap="round" stroke-linejoin="round"><path d="M39 21a17 17 0 1 0-17 17h1m4-10 11 11"/><path d="m14 21 5 5 10-11"/></svg>`
}

/** Render a group's icon, with a tree glyph for newly introduced areas. */
export function areaIcon(area: string): string {
  return featureIcon(areaIcons.get(area) ?? 'tree')
}

/** Render a task icon, inheriting the area's icon for future skills. */
export function skillIcon(skill: Feature): string {
  const icon = skillIcons.get(skill.name)
  return icon ? featureIcon(icon) : areaIcon(skill.area)
}

/** Restrict generated declarations and SVG strokes to a single hex color. */
export function accent(color: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#bca6ff'
}

/** Provide a consistent fragment for opening a skill from any section. */
export function skillAnchor(name: string): string {
  return `habilidade-${escapeHtml(name)}`
}

/** Provide a consistent fragment for opening a journey from its selector or a skill. */
export function journeyAnchor(id: string): string {
  return `jornada-${escapeHtml(id)}`
}

/** Use the singular Portuguese label when a catalog has just one item. */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural
}
