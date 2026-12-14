import type { SkillCase, SkillDetail } from '../types.js'
import { escapeHtml, icon } from './format.js'
import { availableSeries, routing, trends } from './trend.js'

const caseNames = {
  activation: 'Ativação',
  handoff: 'Encaminhamento',
  behavior: 'Comportamento',
}

function exampleCard(example: SkillCase): string {
  return `<li>
      <div class="metadata"><span class="tag">${caseNames[example.kind]}</span><code>${escapeHtml(example.id)}</code></div>
      <p>${escapeHtml(example.request)}</p>
      <p class="description">Destino esperado <code>${escapeHtml(example.expectedSkill)}</code></p>
      <p class="description">${escapeHtml(example.expectation)}</p>
    </li>`
}

function testCases(skill: SkillDetail): string {
  const checks = skill.checks
    .map(
      (check) => `<li>
      <div class="metadata"><span class="tag ${check.passed ? 'gain' : 'loss'}">${check.passed ? 'Passou' : 'Falhou'}</span>
      <b>${escapeHtml(check.name)}</b></div><p class="description">${escapeHtml(check.detail)}</p>
    </li>`,
    )
    .join('')
  return `<h3>${icon('tests')} Testes de contrato executados</h3>
    <p class="description">Estas verificações cobrem os artefatos da skill. A eficácia exige avaliação em uso.</p>
    ${checks ? '<ul class="listing">' + checks + '</ul>' : '<p>Sem verificações registradas.</p>'}
    <h3>${icon('scope')} Casos propostos · ${skill.cases.length}</h3>
    <p class="description">O catálogo descreve o comportamento esperado. Os resultados medidos ficam em Evolução.</p>
    <ol class="listing">${skill.cases.map(exampleCard).join('')}</ol>`
}

function profile(skill: SkillDetail): string {
  const tools = skill.tools.map((tool) => `<code>${escapeHtml(tool)}</code>`).join('')
  const limits = skill.limits.map((limit) => `<li>${escapeHtml(limit)}</li>`).join('')
  return `<dl class="profile">
    <dt>Objetivo da avaliação</dt><dd>${escapeHtml(skill.metric)}</dd>
    <dt>Ferramentas</dt><dd class="tools">${tools || 'Sem ferramentas declaradas'}</dd>
    <dt>Limites de uso</dt><dd><ul>${limits}</ul></dd>
    <dt>Quando faltam informações</dt><dd>${escapeHtml(skill.missingInput)}</dd>
  </dl>`
}

function hasMeasures(skill: SkillDetail): boolean {
  return skill.series.some((group) => group.kind !== 'contract' && group.points.length)
}

function failed(skill: SkillDetail): number {
  return skill.checks.filter((check) => !check.passed).length
}

function tabs(skill: SkillDetail, index: number): string {
  const choices = ['Evolução', 'Testes', 'Perfil']
  const sections = [trends(skill.series, index), testCases(skill), profile(skill)]
  return `<div class="tabs" role="group" aria-label="Detalhes da skill">
    ${choices.map((label, position) => `<button type="button" aria-pressed="${position === 0}" aria-controls="part-${index}-${position}" data-tab>${label}</button>`).join('')}
  </div>
  ${sections.map((content, position) => `<div id="part-${index}-${position}" data-content ${position === 0 ? '' : 'hidden'}>${content}</div>`).join('')}`
}

/** A detail view retains the selected series and section when switching between skills. */
export function detail(skill: SkillDetail, index: number): string {
  const failures = failed(skill)
  return `<article id="skill-${index}" class="panel detail" aria-labelledby="name-${index}" data-detail ${index === 0 ? '' : 'hidden'}>
    <header>
      <div class="eyebrow">${escapeHtml(skill.category)}</div>
      <h2 id="name-${index}" tabindex="-1">${escapeHtml(skill.name)}</h2>
      <p class="description">${escapeHtml(skill.purpose)}</p>
      ${failures ? `<p class="notice failure">${icon('alert')} Falhas de contrato · ${failures}. Confira a aba Testes.</p>` : ''}
    </header>
    ${tabs(skill, index)}
  </article>`
}

function measurementLabel(skill: SkillDetail, measured: boolean, outcome: boolean) {
  if (outcome) return 'Resultado'
  if (!measured) return 'Sem medição'
  const practiced = skill.series.some(
    (group) => group.kind === 'behavior' && !routing(group) && group.points.length,
  )
  return practiced ? 'Comportamento' : 'Seleção'
}

function directoryRow(skill: SkillDetail, index: number): string {
  const measured = hasMeasures(skill)
  const failure = failed(skill) > 0
  const outcome = skill.series.some((group) => group.kind === 'outcome' && group.points.length)
  const badge = failure ? 'Falha' : measurementLabel(skill, measured, outcome)
  const state = failure ? 'loss' : measured ? 'gain' : 'neutral'
  return `<button type="button" class="skill-row" data-row data-measured="${measured}"
    data-outcome="${outcome}" data-category="${escapeHtml(skill.category)}" data-failure="${failure}"
    aria-pressed="${index === 0}" aria-controls="skill-${index}">
    <span><b>${escapeHtml(skill.name)}</b><small>${escapeHtml(skill.category)}</small></span>
    <span class="status ${state}">${badge}</span>
  </button>`
}

/** A catalog filter matches only recorded behavior and outcomes as skill measurements. */
export function directory(skills: SkillDetail[]): string {
  const categories = [...new Set(skills.map((skill) => skill.category))].sort((first, second) =>
    first.localeCompare(second, 'pt-BR'),
  )
  const choices = categories.map((category) => `<option>${escapeHtml(category)}</option>`).join('')
  return `<aside class="panel directory" id="directory" aria-label="Catálogo de skills">
      <div class="catalog-top">
      <h2>Catálogo <span id="matches" role="status">${skills.length} de ${skills.length}</span></h2>
      <label class="search">${icon('search')}<input aria-label="Buscar skill" id="search" type="search" placeholder="Buscar skill" autocomplete="off"></label>
      <div class="filters">
        <select id="category" aria-label="Categoria"><option value="">Categorias</option>${choices}</select>
        <select id="status" aria-label="Medições e falhas"><option value="">Todas</option>
          <option value="yes">Com medição</option><option value="outcome">Com resultado</option><option value="no">Sem medição</option><option value="fail">Com falha</option></select>
      </div></div>
      <div class="rows">${skills.map(directoryRow).join('')}</div>
      <button type="button" id="clear" ${skills.length ? 'hidden' : ''}>Limpar filtros</button>
    </aside>`
}

/** Start with the richest evidence available without reordering the source catalog. */
export function orderedSkills(skills: SkillDetail[]): SkillDetail[] {
  const rank = (skill: SkillDetail): number => {
    const best = availableSeries(skill.series)[0]
    if (!best) return 0
    const kinds = { outcome: 6, behavior: 4, contract: 2 }
    return kinds[best.kind] + Number(best.points.length > 1)
  }
  return [...skills].sort(
    (first, second) => rank(second) - rank(first) || first.name.localeCompare(second.name, 'pt-BR'),
  )
}

/** Count skills with a recorded outcome independently of routing and artifact checks. */
export function skillsWithOutcomes(skills: SkillDetail[]): number {
  return skills.filter((skill) =>
    skill.series.some((group) => group.kind === 'outcome' && group.points.length),
  ).length
}
