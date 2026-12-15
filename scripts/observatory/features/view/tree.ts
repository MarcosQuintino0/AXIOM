import { escapeHtml } from '../../view/format.js'
import type { Feature, FeatureMap, Journey } from '../types.js'
import { accent, countLabel, featureIcon, journeyAnchor, skillAnchor, skillIcon } from './format.js'
import { type FeatureGroup, treeGraph } from './tree-layout.js'

function nextLinks(skill: Feature, directory: Map<string, Feature>): string {
  const links = skill.next.flatMap((name) => {
    const linked = directory.get(name)
    if (!linked) return []
    return `<a class="detail-link" href="#${skillAnchor(name)}" style="--link-accent:${accent(linked.color)}">
      ${skillIcon(linked)}<span>${escapeHtml(linked.title)}</span>${featureIcon('arrow')}</a>`
  })
  return links.length ? `<h3>Caminhos sugeridos</h3><div>${links.join('')}</div>` : ''
}

function disclosures(skill: Feature, journeys: Journey[]): string {
  const related = journeys.filter((journey) =>
    journey.steps.some((step) => step.skill === skill.name),
  )
  return `<details class="detail-disclosure">
    <summary>${featureIcon('tool')}<span>${countLabel(skill.tools.length, 'Ferramenta vinculada', 'Ferramentas vinculadas')} (${skill.tools.length})</span>${featureIcon('chevron')}</summary>
    ${
      skill.tools.length
        ? `<div class="tool-codes">${skill.tools.map((tool) => `<code>${escapeHtml(tool)}</code>`).join('')}</div>`
        : '<p>Nenhuma ferramenta vinculada no contrato.</p>'
    }
    </details>
    ${
      related.length
        ? `<details class="detail-disclosure">
        <summary>${featureIcon('journey')}<span>Jornadas com esta função</span>${featureIcon('chevron')}</summary>
        ${related.map((journey) => `<a class="detail-link" href="#${journeyAnchor(journey.id)}"><span>${escapeHtml(journey.label)}</span>${featureIcon('arrow')}</a>`).join('')}
        </details>`
        : ''
    }`
}

function detail(
  skill: Feature,
  index: number,
  model: FeatureMap,
  directory: Map<string, Feature>,
): string {
  const id = skillAnchor(skill.name)
  return `<article id="${id}" class="tree-detail" tabindex="-1" aria-labelledby="${id}-titulo" data-feature-number="${index + 1}" style="--c:${accent(skill.color)}">
    <a class="tree-back" href="#arvore">${featureIcon('back')} Voltar à árvore</a>
    <div class="detail-meta"><span>${escapeHtml(skill.area)}</span>
      <span class="detail-position" aria-label="Função ${index + 1} de ${model.skills.length}">${String(index + 1).padStart(2, '0')} / ${model.skills.length}</span>
    </div>
    <div class="detail-glyph">${skillIcon(skill)}</div>
    <h2 id="${id}-titulo">${escapeHtml(skill.title)}</h2>
    <code class="skill-slug">${escapeHtml(skill.name)}</code>
    <h3>O que faz</h3>
    <p>${escapeHtml(skill.purpose)}</p>
    ${
      skill.example
        ? `<div class="fiction"><strong class="eyebrow">Exemplo fictício</strong><p>${escapeHtml(skill.example)}</p></div>`
        : ''
    }
    ${nextLinks(skill, directory)}
    ${disclosures(skill, model.journeys)}
    <a class="detail-secondary" href="#conexao-${escapeHtml(skill.name)}">${featureIcon('connections')} <span>Ver conexões</span>${featureIcon('arrow')}</a>
  </article>`
}

/** Show a single skill's details beside the desktop tree or in place of the mobile tree. */
export function renderTree(model: FeatureMap, groups: FeatureGroup[]): string {
  if (!model.skills.length) {
    return '<div class="empty-state"><h2>Nenhuma função no catálogo</h2><p>As funções aparecem aqui quando existem contratos de skills.</p></div>'
  }
  const directory = new Map(model.skills.map((skill) => [skill.name, skill]))
  return `<div class="tree-explorer">
    ${treeGraph(groups)}
    <div class="tree-aside">
      ${model.skills.map((skill, index) => detail(skill, index, model, directory)).join('')}
    </div></div>`
}

/** Correlate the visible leaf with the fragment-selected detail without browser scripts. */
export function treeSelectionCss(count: number): string {
  if (!count) return ''
  const selected = [
    '.tree-screen:not(:has(.tree-detail:target)) .desktop-leaf[data-feature-number="1"]',
    ...Array.from(
      { length: count },
      (_, index) =>
        `.tree-screen:has(.tree-detail[data-feature-number="${index + 1}"]:target) .desktop-leaf[data-feature-number="${index + 1}"]`,
    ),
  ].join(',\n')
  return `:is(${selected}) {
    --leaf-bg: color-mix(in srgb, var(--c) 13%, #111624);
    --leaf-border: color-mix(in srgb, var(--c) 49%, transparent);
    --leaf-text: var(--c);
    --leaf-weight: 600;
    --leaf-dot: var(--c);
    --leaf-glow: 0 0 10px var(--c);
    --leaf-arrow: visible;
  }`
}
