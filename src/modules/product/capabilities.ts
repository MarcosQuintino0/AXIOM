/** Operations a pilot capability may perform. Declared intent only; never a grant. */
type Operation = 'read-mission' | 'read-knowledge' | 'read-local-git' | 'run-lab-tests'

/** Contract of one pilot capability prepared by `product`. */
export interface Capability {
  skill: string
  input: string
  output: string
  area: 'plan' | 'investigate'
  sources: readonly string[]
  operations: readonly Operation[]
  cost: 'low' | 'medium' | 'high'
  dependsOn: readonly string[]
}

const read: readonly Operation[] = ['read-mission', 'read-knowledge']
const run: readonly Operation[] = [...read, 'run-lab-tests']

const CAPABILITIES: readonly Capability[] = [
  {
    skill: 'qa-impacto',
    input: 'mission repositories base/head',
    output: 'changes, risks, gaps',
    area: 'plan',
    sources: ['mission', 'repositories'],
    operations: [...read, 'read-local-git'],
    cost: 'low',
    dependsOn: [],
  },
  {
    skill: 'qa-planejar',
    input: 'ticket, documents, knowledge',
    output: 'test plan',
    area: 'plan',
    sources: ['mission', 'documents', 'knowledge'],
    operations: read,
    cost: 'low',
    dependsOn: [],
  },
  {
    skill: 'qa-investigar',
    input: 'plan or ticket, lab url',
    output: 'session, evidence, report',
    area: 'investigate',
    sources: ['mission', 'documents', 'knowledge', 'lab'],
    operations: run,
    cost: 'high',
    dependsOn: ['qa-planejar'],
  },
  {
    skill: 'qa-comparar',
    input: 'two lab deliveries',
    output: 'differences with evidence',
    area: 'investigate',
    sources: ['mission', 'lab'],
    operations: run,
    cost: 'high',
    dependsOn: [],
  },
  {
    skill: 'qa-retestar',
    input: 'prior finding, fixed delivery',
    output: 'retest verdict',
    area: 'investigate',
    sources: ['mission', 'lab'],
    operations: run,
    cost: 'medium',
    dependsOn: [],
  },
  {
    skill: 'qa-regressao',
    input: 'suite declared in mission',
    output: 'suite results',
    area: 'investigate',
    sources: ['mission', 'lab'],
    operations: run,
    cost: 'high',
    dependsOn: [],
  },
  {
    skill: 'qa-automatizar',
    input: 'plan',
    output: 'test code in QA area',
    area: 'plan',
    sources: ['mission', 'documents'],
    operations: run,
    cost: 'medium',
    dependsOn: ['qa-planejar'],
  },
  {
    skill: 'qa-revisar',
    input: 'observable task, entry condition, granted source',
    output: 'independent verdict',
    area: 'investigate',
    sources: ['granted'],
    operations: ['read-mission'],
    cost: 'medium',
    dependsOn: [],
  },
]

/** Return the declared contract of a routed skill. */
export function capabilityOf(skill: string): Capability | undefined {
  return CAPABILITIES.find((capability) => capability.skill === skill)
}

/**
 * Describe a prepared plan without starting it. `mode` is `execution` only when the
 * operator asked to run and a step may run lab tests; otherwise every step is analysis.
 * Runnable steps keep `run-lab-tests` out of `operations` in analysis mode.
 */
export function describePlan(skills: readonly string[], execute: boolean) {
  const runnable =
    execute && skills.some((skill) => capabilityOf(skill)?.operations.includes('run-lab-tests'))
  const mode: 'analysis' | 'execution' = runnable ? 'execution' : 'analysis'
  return {
    mode,
    steps: skills.map((skill) => {
      const capability = capabilityOf(skill)
      if (!capability) return { skill, declared: false }
      const operations = runnable
        ? capability.operations
        : capability.operations.filter((operation) => operation !== 'run-lab-tests')
      return { ...capability, operations, declared: true }
    }),
    grantsAccess: false,
  }
}
