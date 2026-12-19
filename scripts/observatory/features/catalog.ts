import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { skillFolder } from '../../skill-sources.js'
import { toolCatalog } from '../../tool-catalog/catalog.js'
import { loadCatalog } from '../catalog.js'
import type { SkillDetail } from '../types.js'
import type { FeatureCatalog, FeatureSkill } from './types.js'

function verifyCaseDirectories(root: string, skills: SkillDetail[]) {
  const installed = new Set(skills.map((skill) => skill.name))
  const directory = join(root, 'evals', 'skills')
  const orphaned = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !installed.has(entry.name))
    .map((entry) => entry.name)
    .sort()
  if (orphaned.length)
    throw new Error('Skill cases without a capability profile: ' + orphaned.join(', '))
}

function feature(root: string, skill: SkillDetail, example: string): FeatureSkill {
  const { name, purpose, tools, limits, missingInput, category } = skill
  const path = join(skillFolder(root, name), 'SKILL.md')
  if (!readFileSync(path, 'utf8').trim()) throw new Error('Empty skill instructions: ' + path)
  return { name, purpose, example, tools, limits, missingInput, category }
}

/** Project the validated local registries without running tools or reading historical evaluations. */
export function buildCatalog(root: string): FeatureCatalog {
  const profiles = loadCatalog(root)
  verifyCaseDirectories(root, profiles)
  const tools = toolCatalog(root).tools
  const skills: FeatureSkill[] = []
  const handoffs: FeatureCatalog['handoffs'] = []

  for (const profile of profiles) {
    const cases = profile.cases.toSorted((left, right) => left.id.localeCompare(right.id, 'en'))
    const activation = cases.find((entry) => entry.kind === 'activation')
    if (!activation) throw new Error('Missing activation example: ' + profile.name)
    skills.push(feature(root, profile, activation.request))
    for (const entry of cases) {
      if (entry.kind === 'handoff') {
        handoffs.push({ from: profile.name, to: entry.expectedSkill, example: entry.request })
      }
    }
  }

  return {
    skills,
    tools: tools.map((tool) => tool.id),
    externalTools: tools.filter((tool) => tool.kind === 'external').map((tool) => tool.id),
    handoffs,
  }
}
