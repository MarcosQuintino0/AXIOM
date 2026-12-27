/**
 * Documentation and skill files are read at run time, so no import leads a change to the test
 * that checks them. Each contract below names what it reads. Browser and packaging tests are left
 * to the CI: they check rendering and packing, not the text.
 */
import { type Read, source } from './local-select.js'

const skills = '(?:skills|engineering-skills)/'
const cases = skills + '|evals/skills/'
const reports = 'evals/(?:observatory|results)/'
const studies = 'evals/(?:baselines|experiments|observatory|results)/'
const lessons = 'evals/(?:aprendizados|results)/'
const markdown = '.*\\.md$'

const inputs = (...patterns: string[]) => new RegExp('^(?:' + patterns.join('|') + ')')

const unit = (name: string) => 'tests/unit/' + name + '.test.ts'
const contract = (name: string) => 'tests/contracts/' + name + '.test.ts'
const integration = (name: string) => 'tests/integration/' + name + '.test.ts'

export const contracts: [string, RegExp][] = [
  [
    contract('records'),
    inputs(
      'mudancas/',
      'docs/arquitetura/decisoes/',
      'evals/(?:experiments|aprendizados|results)/',
      skills,
    ),
  ],
  [
    contract('decision-records'),
    inputs('docs/arquitetura/decisoes/', '(?:CHANGELOG|README)\\.md$', 'package(?:-lock)?\\.json$'),
  ],
  [contract('documentation'), inputs(markdown, skills)],
  [contract('skill-artifacts'), inputs(cases)],
  [contract('skill-exercise'), inputs(cases)],
  [contract('measurement-integrity'), inputs(cases)],
  [contract('features'), inputs(cases)],
  [contract('generators'), inputs(cases)],
  [contract('observatory-routing'), inputs(cases)],
  [contract('lab-measurements'), inputs(cases, reports, 'evals/skills-lab/')],
  [contract('skill-history'), inputs(reports, 'evals/skills-lab/')],
  [contract('observatory-history'), inputs(cases, reports, 'docs/validacao-v9\\.md$')],
  [
    contract('orbit-research'),
    inputs(cases, studies, 'docs/arquitetura/', 'docs/validacao-v9\\.md$'),
  ],
  [
    contract('orbit-goals'),
    inputs(
      studies,
      'docs/(?:arquitetura|engenharia|seguranca)/',
      'docs/(?:automacao-api-metricas|automacao-criterios|criterios-excelencia|validacao-v9)\\.md$',
    ),
  ],
  [contract('orbit-usage-study'), inputs('evals/results/')],
  [contract('tool-catalog'), inputs(skills)],
  [contract('automation-knowledge-profile'), inputs(skills)],
  [contract('product-map-effects'), inputs(skills)],
  [contract('skill-product-map'), inputs(skills)],
  [contract('skill-qa-performance'), inputs(cases)],
  [contract('skill-qa-performance-tela'), inputs(cases, 'docs/performance/')],
  [contract('guardrails'), inputs(skills, 'docs/experiments\\.md$')],
  [contract('automation'), inputs('docs/automacao(?:-projeto)?\\.md$')],
  [unit('skill-task-contract'), inputs(cases)],
  [unit('automation-skill-contract'), inputs(cases)],
  [unit('features-catalog'), inputs(cases)],
  [unit('perfis'), inputs(markdown, cases, 'evals/', 'docs/releases/')],
  [unit('performance-health'), inputs('docs/performance/')],
  [unit('performance-review-fixes'), inputs('docs/performance/')],
  // Behavior tests that load the real skills.
  [unit('automation-decision'), inputs(skills)],
  [unit('engineering-feedback'), inputs(skills, lessons)],
  [integration('engineering-feedback'), inputs(skills, lessons)],
  [integration('product-command'), inputs(skills)],
  [integration('team'), inputs(skills, 'docs/experiments\\.md$')],
  [integration('investigation-reference'), inputs(skills, 'docs/experiments\\.md$')],
  [integration('coverage'), inputs(skills)],
]

/** Contract files under tests/contracts that do not check repository documents. */
export const unrelated = [
  'api-automation',
  'architecture-evidence',
  'architecture',
  'capabilities',
  'ci-local',
  'ci-pipeline',
  'ci-plan',
  'ci-shard',
  'ci-trace',
  'consumer-install',
  'delivery',
  'diff-coverage',
  'distribution',
  'governance',
  'guard-integrity',
  'guide-reading',
  'guide-study',
  'integrity',
  'knowledge-rehearsal',
  'lab-decision',
  'measurements',
  'orbit-goals-assessment',
  'orbit-usage',
  'protection',
  'quality-budget',
  'quality-gates',
  'stability-runner',
].map(contract)

// Quoted paths of repository documents, as written by a test that reads one.
const named =
  /['"`](?:\.\.\/)*((?:docs|skills|engineering-skills|evals|mudancas)\/[\w./-]+\.(?:md|json))['"`]/g

/** Tests that name a changed document. */
function quoting(files: Set<string>, tests: string[], read: Read) {
  return tests.filter((test) =>
    [...(read(test) ?? '').matchAll(named)].some(([, path = '']) => files.has(path)),
  )
}

/** Contract tests a change asks for, beside what the imports reach. */
export function contractTests(files: string[], tests: string[], read: Read = source) {
  const changed = new Set(files)
  const listed = contracts
    .filter(([, reads]) => files.some((file) => reads.test(file)))
    .map(([test]) => test)
  const direct = tests.filter((test) => /^tests\/(?:unit|integration)\//.test(test))
  const chosen = new Set([...listed, ...quoting(changed, direct, read)])
  return tests.filter((test) => chosen.has(test))
}
