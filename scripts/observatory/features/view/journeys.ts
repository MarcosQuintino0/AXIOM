import { escapeHtml } from '../../view/format.js'
import type { Feature, FeatureMap, Journey } from '../types.js'
import { accent, featureIcon, journeyAnchor, skillAnchor, skillIcon } from './format.js'

function station(
  step: Journey['steps'][number],
  skill: Feature | undefined,
  index: number,
): string {
  const row = Math.floor(index / 3)
  const column = row % 2 ? 3 - (index % 3) : 1 + (index % 3)
  const style = `--c:${accent(skill?.color ?? '')};--row:${row + 1};--column:${column}`
  const meta = `<span class="station-meta">${skill ? skillIcon(skill) : featureIcon('tree')}
    <code>${escapeHtml(step.skill)}</code><b aria-hidden="true">${String(index + 1).padStart(2, '0')}</b></span>`
  const card = `${meta}<h3>${escapeHtml(step.title)}</h3><p>${escapeHtml(step.text)}</p>`
  return `<li class="station" style="${style}">
    ${skill ? `<a href="#${skillAnchor(skill.name)}">${card}</a>` : `<div>${card}</div>`}
  </li>`
}

function journeyCard(journey: Journey, directory: Map<string, Feature>): string {
  const id = journeyAnchor(journey.id)
  const alternative = directory.get(journey.alternative)
  return `<article class="journey" id="${id}" tabindex="-1" aria-labelledby="${id}-titulo">
    <strong class="eyebrow">Exemplo fictício</strong>
    <h2 id="${id}-titulo">${escapeHtml(journey.title)}</h2>
    <p>${escapeHtml(journey.intro)}</p>
    <ol class="journey-track">${journey.steps.map((step, index) => station(step, directory.get(step.skill), index)).join('')}</ol>
    <div class="journey-note">
      <p><strong>Ponto de decisão</strong> ${escapeHtml(journey.decision)}</p>
      ${
        alternative
          ? `<a href="#${skillAnchor(alternative.name)}">Abrir etapa de desvio · ${escapeHtml(alternative.title)} ${featureIcon('arrow')}</a>`
          : ''
      }
    </div>
  </article>`
}

/** Render the examples as browser history-friendly anchors and ordered stages. */
export function renderJourneys(model: FeatureMap): string {
  if (!model.journeys.length) {
    return '<div class="empty-state"><h2>Nenhuma jornada disponível</h2><p>As jornadas aparecem quando todas as funções de uma sequência estão no catálogo.</p></div>'
  }
  const directory = new Map(model.skills.map((skill) => [skill.name, skill]))
  return `<nav class="journey-switch" aria-label="Escolher jornada">
    ${model.journeys.map((journey, index) => `<a href="#${journeyAnchor(journey.id)}" data-journey-number="${index + 1}">${escapeHtml(journey.label)}</a>`).join('')}
  </nav>
  <div class="journey-cards">${model.journeys.map((journey) => journeyCard(journey, directory)).join('')}</div>`
}
