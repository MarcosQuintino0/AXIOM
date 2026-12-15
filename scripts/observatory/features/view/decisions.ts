import { escapeHtml as html, icon } from '../../view/format.js'
import { investigationSkill, outcomes, reportSkill, reviewSkill } from '../decisions.js'
import type { FeatureMap } from '../types.js'

function decision(item: (typeof outcomes)[number], limit: string) {
  const stages = [
    ['Entrada', item.input],
    ['Regra', item.rule],
    ['Evidência', item.evidence],
    ['Decisão', item.choice],
    ['Saída', item.output],
  ]
  return `<article class="verdict" id="decisao-${item.id}" tabindex="-1" style="--accent:${item.color}">
    <small>Exemplo fictício · ${item.title}</small><h2>${item.heading}</h2>
    <ol>${stages.map(([label, text], i) => `<li><span>0${i + 1}</span><h3>${label}</h3><p>${text}</p></li>`).join('')}</ol>
    <a href="#habilidade-${item.target}">${item.action} ${icon('arrow')}</a>
    <details><summary>Quando parar ou pedir revisão</summary>
      <p>${html(limit)} Se o controle independente refutar a suspeita, registre o motivo e encerre o achado sem abrir chamado.</p>
      <p>Critérios de <a href="#habilidade-${reviewSkill}">${reviewSkill}</a> e <a href="#habilidade-${reportSkill}">${reportSkill}</a>.
      Exemplos adaptados dos casos públicos de ${investigationSkill} e ${reviewSkill} em <code>evals/skills/</code>.</p>
    </details></article>`
}

/** Explain observable review criteria with illustrative outcomes, independent of any live session. */
export function renderDecisions(model: FeatureMap) {
  const review = model.skills.find((skill) => skill.name === reviewSkill)
  if (!review) return '<p>Critérios de revisão indisponíveis.</p>'
  return `<div class="decision-head"><p>Como uma suspeita chega a um parecer? Compare duas situações fictícias de revisão independente.</p>
    <nav aria-label="Parecer">${outcomes.map(({ id, title }) => `<a href="#decisao-${id}">${title}</a>`).join('')}</nav></div>
    ${outcomes.map((item) => decision(item, review.missingInput)).join('')}`
}
