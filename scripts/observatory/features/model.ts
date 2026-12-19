import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { skillFolder } from '../../skill-sources.js'
import { buildCatalog } from './catalog.js'
import { investigationSkill, outcomes, reportSkill, reviewSkill } from './decisions.js'
import { journeys } from './journeys.js'
import type { Exchange, Feature, FeatureCatalog, FeatureMap, FeatureSkill } from './types.js'

// Only the display order, short labels and task grouping are editorial.
const areas = [
  [
    'Planejar',
    '#bca6ff',
    {
      inteligencia: 'Mapa de cobertura',
      impacto: 'Análise de impacto',
      planejar: 'Plano de testes',
      coordenar: 'Coordenação de agentes',
    },
  ],
  [
    'Investigar',
    '#63d4ef',
    {
      investigar: 'Investigação de bugs',
      explorar: 'Exploração de cenários',
      comparar: 'Comparação de versões',
      metricas: 'Consumo e limites',
    },
  ],
  [
    'Validar',
    '#61dfbc',
    {
      revisar: 'Revisão independente',
      reportar: 'Relato do defeito',
      retestar: 'Reteste da correção',
    },
  ],
  [
    'Prevenir regressões',
    '#ffbe79',
    {
      automatizar: 'Automação do defeito',
      regressao: 'Suíte de regressão',
      'release-notes': 'Notas de versão',
    },
  ],
  [
    'Evoluir o projeto',
    '#ff95b5',
    {
      'avaliar-skill': 'Avaliação de skills',
      evoluir: 'Experimentos de QA',
      arquitetura: 'Arquitetura interna',
      desenvolver: 'Desenvolvimento',
      qualidade: 'Controles de qualidade',
    },
  ],
] as const

function instructions(root: string, name: string, marker: string) {
  const source = relative(root, join(skillFolder(root, name), 'SKILL.md'))
    .split(sep)
    .join('/')
  if (!readFileSync(join(root, source), 'utf8').includes(marker))
    throw new Error('Review feature evidence in ' + source + ' for ' + marker)
  return source
}

function documentedExchanges(root: string): Exchange[] {
  function exchange(from: string, to: string, marker: string, evidence: string) {
    return { from, to, evidence, source: instructions(root, to, marker) }
  }
  return [
    exchange(
      'qa-investigar',
      'qa-revisar',
      'até a sua primeira observação',
      'Tarefa em ambiente restaurado. O revisor recebe o relato completo após a primeira observação independente.',
    ),
    exchange(
      'qa-revisar',
      'qa-reportar',
      'último parecer `confirmed`',
      'Parecer independente vigente para preparar o chamado local.',
    ),
    exchange(
      'qa-reportar',
      'qa-retestar',
      'retest F1',
      'Chamado confirmado com os passos e valores que devem ser comparados.',
    ),
    exchange(
      'qa-retestar',
      'qa-automatizar',
      'retest F1',
      'Reteste aprovado e referência da falha original para validar o teste.',
    ),
    exchange(
      'qa-automatizar',
      'qa-regressao',
      'testes promovidos',
      'Teste validado nas duas versões e disponível para seleção.',
    ),
    exchange(
      'qa-impacto',
      'qa-release-notes',
      'IDs presentes em impact',
      'Mudanças identificadas no intervalo de commits para o rascunho local.',
    ),
  ]
}

function suggestions(name: string, catalog: FeatureCatalog) {
  const targets = journeys.flatMap(({ steps }) =>
    steps.flatMap(({ skill }, index) => {
      const following = steps[index + 1]
      return skill === name && following ? [following.skill] : []
    }),
  )
  // Routing examples are alternative requests, not proof of a transfer.
  for (const route of catalog.handoffs) if (route.from === name) targets.push(route.to)
  return [...new Set(targets)]
}

function groupByTask(catalog: FeatureCatalog): Feature[] {
  const remaining = new Map(catalog.skills.map((skill) => [skill.name, skill]))
  const ordered: Feature[] = []
  function add(skill: FeatureSkill, area: string, color: string, title: string) {
    ordered.push({ ...skill, area, color, title, next: suggestions(skill.name, catalog) })
    remaining.delete(skill.name)
  }
  for (const [area, color, labels] of areas) {
    for (const [key, title] of Object.entries(labels)) {
      const skill = remaining.get('qa-' + key)
      if (!skill) throw new Error('Stale feature label: qa-' + key)
      add(skill, area, color, title)
    }
  }
  for (const skill of remaining.values()) add(skill, 'Outras tarefas', '#bdd2ff', skill.name)
  return ordered
}

/** Reject obsolete destinations instead of dropping a step from an illustrated workflow. */
export function checkReferences(map: Omit<FeatureMap, 'fingerprint'>) {
  const names = new Set(map.skills.map((item) => item.name))
  for (const name of [
    reviewSkill,
    reportSkill,
    investigationSkill,
    ...outcomes.map((item) => item.target),
  ]) {
    if (!names.has(name)) throw new Error('Unknown decision destination: ' + name)
  }
  const destinations = [
    ...map.skills.flatMap((item) => item.next),
    ...map.exchanges.flatMap(({ from, to }) => [from, to]),
    ...map.journeys.flatMap(({ steps, alternative }) => [
      ...steps.map((step) => step.skill),
      alternative,
    ]),
  ]
  for (const name of destinations) {
    if (!names.has(name)) throw new Error('Unknown feature destination: ' + name)
  }
}

/** Hash the projection, not a clock or Git checkout, so identical inputs produce identical files. */
export function buildFeatureMap(root: string): FeatureMap {
  const catalog = buildCatalog(root)
  const skills = groupByTask(catalog)
  instructions(root, 'qa-inteligencia', 'product-map render')
  const coverage = skills.find((item) => item.name === 'qa-inteligencia')
  if (coverage)
    coverage.purpose =
      'Mostrar a cobertura por módulo, tela e operação e indicar onde falta uma comparação revisada. ' +
      coverage.purpose
  const exchanges = documentedExchanges(root)
  instructions(root, reviewSkill, 'confirmed, refuted ou inconclusive')
  const data = { ...catalog, skills, journeys, exchanges }
  checkReferences(data)
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ ...data, outcomes }))
    .digest('hex')
    .slice(0, 10)
  return { ...data, fingerprint }
}
