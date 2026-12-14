import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { read } from '../core/persistence/json.js'
import type { policy } from '../core/policy.js'
import { requireThat } from '../core/shared/assertions.js'
import type { Mission } from '../core/types.js'

const packageRoot = new URL('../../', import.meta.url)
const maximumActions = 8
const actionHeadings = new Map([
  ['assert', 'Asserções'],
  ['database', 'Persistência'],
  ['network', 'Latência'],
  ['session', 'Duas sessões'],
  ['api', 'Dados criados'],
])

function packagedText(path: string) {
  return readFileSync(new URL(path, packageRoot), 'utf8')
}

/** Read the distributed investigative skill. */
export function skill() {
  return packagedText('skills/qa-investigar/SKILL.md')
}

/** Read the command protocol from the installed package. */
export function help() {
  return packagedText('skills/qa-investigar/references/protocolo.md')
}

/** Read the version of the package containing this CLI. */
export function version() {
  const packageFile = new URL('package.json', packageRoot)
  return 'V' + read<{ version: string }>(fileURLToPath(packageFile)).version
}

/** Show the action reference or the sections relevant to a comma-separated action list. */
export function actionDocumentation(selection?: string) {
  const documentation = packagedText('docs/experiments.md')
  if (!selection) return documentation
  const names = selection.split(',')
  requireThat(
    names.length <= maximumActions && names.every((name) => /^[a-zA-Z]+$/.test(name)),
    'Selecione até oito ações',
  )
  const sections = documentation.split(/^## /m)
  const lines = documentation.split('\n')
  const fragments = names.map((name) => {
    const row = lines.find((line) => line.startsWith('| `' + name + '` |'))
    const heading = actionHeadings.get(name)
    const details = heading && sections.find((section) => section.startsWith(heading))
    requireThat(row || details, 'Ação desconhecida')
    return [row, details].filter(Boolean).join('\n')
  })
  return [...new Set(fragments)].join('\n')
}

/** Show the mission with the policy budget used throughout its session. */
export function missionDetails(mission: Mission, budget: ReturnType<typeof policy>) {
  return { ...mission, budget }
}

/** Present the startup instructions followed by its validated mission. */
export function orientation(mission: Mission, budget: ReturnType<typeof policy>) {
  return [
    packagedText('skills/qa-investigar/references/inicio.md'),
    JSON.stringify(missionDetails(mission, budget)),
  ].join('\n')
}

/** Assemble the skill, validated mission, and references for an investigating agent. */
export function briefing(mission: Mission, budget: ReturnType<typeof policy>) {
  return [
    skill(),
    JSON.stringify(missionDetails(mission, budget)),
    help(),
    actionDocumentation(),
  ].join('\n')
}
