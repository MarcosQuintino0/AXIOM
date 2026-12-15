import { escapeHtml as html, icon } from '../../view/format.js'
import type { Feature, FeatureMap } from '../types.js'
import { accent } from './format.js'

function focusLink(skill: Feature) {
  return `<a class="focus-link" href="#conexao-${html(skill.name)}" style="--accent:${accent(skill.color)}">${html(skill.title)} ${icon('arrow')}</a>`
}

function tools(model: FeatureMap, skill: Feature) {
  return skill.tools
    .map((tool) => {
      const peers = model.skills.filter((item) => item !== skill && item.tools.includes(tool))
      const external = model.externalTools.includes(tool) ? ' · externa' : ''
      const title = `<code>${html(tool)}</code>${external}`
      if (!peers.length) return `<p class="solo-tool">${title} · só aqui</p>`
      return `<details class="tool-peers"><summary>${title}<span>+${peers.length} ${peers.length === 1 ? 'skill' : 'skills'}</span></summary>
      ${peers.map(focusLink).join('')}</details>`
    })
    .join('')
}

function evidence(model: FeatureMap, skill: Feature) {
  const rows = model.exchanges.filter(({ from, to }) => from === skill.name || to === skill.name)
  if (!rows.length) return '<p>Nenhuma troca documentada neste mapa.</p>'
  return rows
    .map(({ from, to, evidence, source }) => {
      const receives = to === skill.name
      const other = receives ? from : to
      return `<div class="exchange">
      <a href="#conexao-${html(other)}"><span>${receives ? 'Recebe de' : 'Entrega a'} <strong>${html(other)}</strong></span> ${icon('arrow')}</a>
      <p>${html(evidence)}</p><small>${html(source)}</small></div>`
    })
    .join('')
}

function paths(model: FeatureMap, skill: Feature) {
  return skill.next
    .map((name) => {
      const target = model.skills.find((item) => item.name === name)
      if (!target) throw new Error('Unresolved feature: ' + name)
      const journeys = model.journeys.filter(({ steps }) =>
        steps.some((step, i) => step.skill === skill.name && steps[i + 1]?.skill === name),
      )
      const examples = model.handoffs.filter(({ from, to }) => from === skill.name && to === name)
      return `<div class="route">${focusLink(target)}
      ${journeys.map(({ id, label }) => `<a class="route-story" href="#jornada-${html(id)}">${html(label)}</a>`).join('')}
      ${examples.map(({ example }) => `<details><summary>Pedido fictício</summary><p>${html(example)}</p></details>`).join('')}</div>`
    })
    .join('')
}

function focused(model: FeatureMap, skill: Feature) {
  return `<article class="focus-map" tabindex="-1" id="conexao-${html(skill.name)}" style="--accent:${accent(skill.color)}">
    <div class="focus-node">
      <small>${html(skill.name)}</small><h2>${html(skill.title)}</h2>
      <a href="#habilidade-${html(skill.name)}">Ver função ${icon('arrow')}</a>
    </div>
    <div class="relations">
      <section><h3>Ferramentas declaradas</h3>
        <p>Abra uma ferramenta compartilhada para ver as outras skills que a declaram.</p>
        ${tools(model, skill) || '<p>Sem ferramentas vinculadas.</p>'}</section>
      <section><h3>Troca de evidência</h3>
        <p>O que passa de uma skill para outra, conforme o guia indicado.</p>
        ${evidence(model, skill)}</section>
      <section><h3>Caminhos sugeridos</h3>
        <p>A próxima função depende da tarefa. Veja a jornada ou o pedido que a justifica.</p>
        ${paths(model, skill) || '<p>Sem sugestão para esta função.</p>'}</section>
    </div>
  </article>`
}

/** Keep the picker shared and each relationship scoped to one skill, even without scripts. */
export function renderConnections(model: FeatureMap) {
  const first = model.skills.find((item) => item.name === 'qa-investigar') ?? model.skills[0]
  if (!first) return '<p>Sem funções para conectar.</p>'
  const ordered = [first, ...model.skills.filter((item) => item !== first)]
  return `<details class="focus-picker"><summary>${icon('map')} Escolher outra função</summary>
    <div>${model.skills.map(focusLink).join('')}</div></details>
    <div class="network">${ordered.map((skill) => focused(model, skill)).join('')}</div>`
}
