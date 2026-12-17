import { escapeHtml } from '../../view/format.js'
import type { Feature } from '../types.js'
import { accent, areaIcon, brandMark, featureIcon, skillAnchor } from './format.js'

export interface FeatureGroup {
  area: string
  color: string
  leaves: { skill: Feature; number: number }[]
}

interface Branch {
  group: FeatureGroup
  center: number
  leaves: { skill: Feature; number: number; center: number }[]
}

const PLOT_PADDING = 11
const GROUP_GAP = 14
const LEAF_HEIGHT = 32
const MIN_PLOT_HEIGHT = 252

/** Preserve model order in both the desktop graph and compact disclosure tree. */
export function featureGroups(skills: Feature[]): FeatureGroup[] {
  const groups = new Map<string, FeatureGroup>()
  for (const [index, skill] of skills.entries()) {
    const group = groups.get(skill.area) ?? {
      area: skill.area,
      color: accent(skill.color),
      leaves: [],
    }
    group.leaves.push({ skill, number: index + 1 })
    groups.set(group.area, group)
  }
  return [...groups.values()]
}

function layout(groups: FeatureGroup[]): { branches: Branch[]; height: number } {
  let bottom = PLOT_PADDING
  const branches = groups.map((group) => {
    const start = bottom
    const leaves = group.leaves.map((leaf) => {
      const center = bottom + LEAF_HEIGHT / 2
      bottom += LEAF_HEIGHT
      return { ...leaf, center }
    })
    const singleLeafSpace = Math.max(0, (58 - (bottom - start)) / 2)
    const center = (start + bottom) / 2 + singleLeafSpace
    bottom += GROUP_GAP + singleLeafSpace * 2
    return {
      group,
      center,
      leaves: leaves.map((leaf) => ({ ...leaf, center: leaf.center + singleLeafSpace })),
    }
  })
  const height = bottom - GROUP_GAP + PLOT_PADDING + 2
  if (height >= MIN_PLOT_HEIGHT) return { branches, height }
  const offset = (MIN_PLOT_HEIGHT - height) / 2
  return {
    height: MIN_PLOT_HEIGHT,
    branches: branches.map((branch) => ({
      ...branch,
      center: branch.center + offset,
      leaves: branch.leaves.map((leaf) => ({ ...leaf, center: leaf.center + offset })),
    })),
  }
}

function paths(branch: Branch, root: number): string {
  const { center, group, leaves } = branch
  const links = leaves.map(
    (leaf) =>
      `<path d="M570 ${center} C626 ${center} 604 ${leaf.center} 660 ${leaf.center}" opacity=".68"/>`,
  )
  return `<g stroke="${group.color}"><path d="M100 ${root} C205 ${root} 160 ${center} 260 ${center}" opacity=".82"/>${links.join('')}</g>`
}

function groupTitle(group: FeatureGroup): string {
  return `${areaIcon(group.area)}<span>${escapeHtml(group.area)}</span><small>${group.leaves.length}</small>`
}

function leafLink(leaf: FeatureGroup['leaves'][number], className: string, style = ''): string {
  return `<a class="${className}" data-feature-number="${leaf.number}" href="#${skillAnchor(leaf.skill.name)}"${style}>
    <span>${escapeHtml(leaf.skill.title)}</span>${featureIcon('arrow')}</a>`
}

function desktopBranch(branch: Branch): string {
  const { center, group, leaves } = branch
  return `<section class="desktop-branch" style="--c:${group.color}" aria-label="${escapeHtml(group.area)}">
    <h2 class="branch-label" style="--y:${center}px">${groupTitle(group)}</h2>
    ${leaves
      .map((leaf) => leafLink(leaf, 'desktop-leaf', ` style="--y:${leaf.center}px"`))
      .join('')}</section>`
}

// For extended labels, let the browser lay out both words and unbroken identifiers.
function flowingTree(groups: FeatureGroup[]) {
  return `<div class="desktop-tree flowing-tree">
    <p class="flow-root">${brandMark()} QA Intelligence</p>
    ${groups
      .map(
        (group) => `<section style="--c:${group.color}">
      <h2 class="branch-label">${groupTitle(group)}</h2>
      <div>${group.leaves.map((leaf) => leafLink(leaf, 'desktop-leaf')).join('')}</div>
    </section>`,
      )
      .join('')}
  </div>`
}

function desktopGraph(groups: FeatureGroup[]): string {
  const leaves = groups.flatMap((group) => group.leaves)
  if (
    leaves.length > 32 ||
    leaves.some(({ skill }) => skill.title.length > 22 || skill.title === skill.name)
  )
    return flowingTree(groups)
  const { branches, height } = layout(groups)
  return `<div class="desktop-tree" style="--plot-height:${height}px">
    <span class="tree-key">Visão geral</span>
    <svg class="tree-lines" aria-hidden="true" viewBox="0 0 1000 ${height}" preserveAspectRatio="none">
      ${branches.map((branch) => paths(branch, height / 2)).join('')}
    </svg>
    <div class="tree-core">${brandMark()}<b>QA Intelligence</b></div>
    ${branches.map(desktopBranch).join('')}</div>`
}

function compactGraph(groups: FeatureGroup[]): string {
  return `<div class="compact-tree">
    <p class="compact-root">${brandMark()}<strong>QA Intelligence</strong></p>
    ${groups
      .map(
        (
          group,
          index,
        ) => `<details class="tree-group" style="--c:${group.color}"${index === 0 ? ' open' : ''}>
          <summary>${groupTitle(group)}${featureIcon('chevron')}</summary>
          <div class="compact-leaves">${group.leaves.map((leaf) => leafLink(leaf, 'compact-leaf')).join('')}</div>
        </details>`,
      )
      .join('')}</div>`
}

/** Render both tree layouts. CSS exposes only the layout suited to the current width. */
export function treeGraph(groups: FeatureGroup[]): string {
  return `<div class="tree-canvas">${desktopGraph(groups)}${compactGraph(groups)}</div>`
}
