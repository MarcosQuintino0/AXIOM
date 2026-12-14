import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { digest } from '../../src/core/shared/hash.js'
import type { Measurement, SkillCase, SkillDetail } from './types.js'
import { checked, closed, textValue } from './validation.js'

interface Trial {
  skill: string
  item: SkillCase
  id: string
}

interface Answer {
  id: string
  selected: string
}

interface Response {
  protocol: string
  version: string
  date: string
  model: string
  source: string
  answers: Answer[]
}

const schema = closed({
  protocol: textValue,
  version: textValue,
  date: textValue,
  model: textValue,
  source: textValue,
  answers: { type: 'array', minItems: 1, items: closed({ id: textValue, selected: textValue }) },
})

function description(root: string, skill: string) {
  const file = readFileSync(join(root, 'skills', skill, 'SKILL.md'), 'utf8')
  const value = /^description: (.+)$/m.exec(file)?.[1]?.trim()
  if (!value) throw new Error('Missing description for ' + skill)
  return { skill, description: value }
}

function trials(skills: SkillDetail[]) {
  return skills
    .flatMap(({ name, cases }) =>
      cases
        .filter((item) => item.kind !== 'behavior')
        .map((item) => ({ skill: name, item, id: digest(item.request).slice(0, 16) })),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
}

/** Generate a development exercise with the prompts and catalog only. Keep the scoring key private. */
export function routingExam(root: string, skills: SkillDetail[]) {
  const entries = trials(skills)
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length)
    throw new Error('Duplicate routing request')
  const catalog = skills.map((skill) => description(root, skill.name))
  const version = digest(JSON.stringify(catalog)).slice(0, 16)
  const key = entries.map(({ id, item, skill }) => [id, skill, item.kind, item.expectedSkill])
  const protocol = 'Roteamento v1 · ' + digest(JSON.stringify(key)).slice(0, 16)
  const tasks = entries.map(({ id, item }) => ({ id, request: item.request }))
  return { protocol, version, catalog, tasks }
}

function grade(entries: Trial[], answers: Map<string, string>, response: Response): Measurement {
  const first = entries[0]
  if (!first) throw new Error('A routing cohort cannot be empty')
  const activation = first.item.kind === 'activation'
  const { date, version, model, source, protocol } = response
  const passed = entries.filter(({ item, id }) => answers.get(id) === item.expectedSkill).length
  return {
    date,
    version,
    model,
    source,
    protocol,
    skill: first.skill,
    kind: 'behavior',
    metric: activation ? 'Ativação correta' : 'Encaminhamento correto',
    passed,
    total: entries.length,
    note: 'Seleção pelo catálogo em casos de desenvolvimento. A amostra não mede execução da skill.',
  }
}

/** Require one decision per request. Unknown skill names and abstentions count as misses. */
export function scoreRouting(root: string, skills: SkillDetail[], value: unknown): Measurement[] {
  const response = checked<Response>(value, schema, 'Routing exercise')
  const exam = routingExam(root, skills)
  if (response.protocol !== exam.protocol || response.version !== exam.version) {
    throw new Error('The case set or catalog differs from the exercise')
  }
  const answers = new Map(response.answers.map(({ id, selected }) => [id, selected]))
  if (
    response.answers.length !== exam.tasks.length ||
    exam.tasks.some((task) => !answers.has(task.id))
  ) {
    throw new Error('Expected one answer for every request, including abstentions')
  }
  const groups = Map.groupBy(trials(skills), ({ skill, item }) => skill + '/' + item.kind)
  return Array.from(groups.values(), (group) => grade(group, answers, response))
}
