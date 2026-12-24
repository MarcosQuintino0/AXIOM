import type { IconName } from './design/icons.js'

export interface AutomationKind {
  label: string
  icon: IconName
}

const kinds: readonly (readonly [RegExp, AutomationKind])[] = [
  [/^apis?$/, { label: 'API', icon: 'api' }],
  [/^(web|front|frontend)$/, { label: 'Front-end', icon: 'web' }],
  [/^(jobs?|batch)$/, { label: 'Jobs', icon: 'jobs' }],
  [/^(perf|performance|k6|load)$/, { label: 'Performance', icon: 'perf' }],
  [/^(acess|a11y|accessib)/, { label: 'Acessibilidade', icon: 'a11y' }],
  [/^(confiab|reliab)/, { label: 'Confiabilidade', icon: 'shield' }],
]

/** Test type suggested by the repository name. An unrecognised name is shown as it is. */
export function automationKind(project: string): AutomationKind {
  const name = project.split('/').at(-1) ?? project
  const words = name.toLowerCase().split(/[-_.]/)
  const found = kinds.find(([pattern]) => words.some((word) => pattern.test(word)))
  return found ? { ...found[1] } : { label: name, icon: 'layers' }
}
