/** Single approval of a workflow: every required job passed and every test file ran once. */
import { appendFileSync, globSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import type { Plan } from './plan.ts'

type Plans = typeof import('./plan.ts')

export interface FileRun {
  file: string
  ms: number
  tests: number
  failed: number
  disabled: number
}

export interface Manifest {
  platform: 'linux' | 'windows'
  shard: number
  of: number
  files: FileRun[]
}

export interface Evidence {
  plan: Plan
  platform: Manifest['platform']
  needs: Record<string, { result?: string } | undefined>
  manifests: Manifest[]
  tests: string[]
}

/** On Windows the static checks only repeat Linux, so a chosen run leaves them out. */
function requiredJobs({ plan, platform }: Evidence) {
  if (platform === 'linux') return ['plan', 'static', 'test', 'coverage']
  return plan.mode === 'mudanca' ? ['plan', 'test'] : ['plan', 'static', 'test']
}

function parts({ plan, platform, manifests }: Evidence) {
  const expected = plan.shards.join()
  const found = manifests.map((part) => part.shard).sort((a, b) => a - b)
  const errors = []
  if (found.join() !== expected)
    errors.push('Partes recebidas [' + found.join() + '], esperadas [' + expected + ']')
  if (manifests.some((part) => part.platform !== platform || part.of !== plan.shards.length))
    errors.push('Manifesto de outro sistema ou de outra divisão')
  return errors
}

function files({ plan, manifests, tests }: Evidence) {
  const expected = new Set(plan.tests === 'all' ? tests : plan.tests)
  const seen = new Set<string>()
  const errors = []
  for (const row of manifests.flatMap((part) => part.files)) {
    if (seen.has(row.file)) errors.push('Arquivo repetido: ' + row.file)
    if (!expected.has(row.file)) errors.push('Arquivo fora do plano: ' + row.file)
    if (!row.tests || row.failed || row.disabled)
      errors.push('Sem testes, com falha ou com teste pulado: ' + row.file)
    seen.add(row.file)
  }
  for (const file of expected) if (!seen.has(file)) errors.push('Arquivo não rodou: ' + file)
  return errors
}

/** Problems that block the approval. An empty list approves. */
export function verify(evidence: Evidence) {
  const errors = requiredJobs(evidence)
    .filter((job) => evidence.needs[job]?.result !== 'success')
    .map((job) => 'Trabalho exigido sem sucesso: ' + job)
  if (!evidence.plan.shards.length) errors.push('Plano sem partes')
  errors.push(...parts(evidence), ...files(evidence))
  return errors
}

/** Manifests of every part found under a download folder. */
export function manifestsIn(folder: string): Manifest[] {
  return globSync(folder.replaceAll('\\', '/') + '/**/manifest-*.json').map(
    // type rationale: manifests of shard.ts in this run; verify() checks their content.
    (file) => JSON.parse(readFileSync(file, 'utf8')) as Manifest,
  )
}

/** Markdown shown on the run page, with a visible warning when the wait grows. */
export function summary(evidence: Evidence, errors: string[], minutes: number) {
  const rows = evidence.manifests
    .sort((a, b) => a.shard - b.shard)
    .map((part) => {
      const tests = part.files.reduce((sum, row) => sum + row.tests, 0)
      const seconds = Math.round(part.files.reduce((sum, row) => sum + row.ms, 0) / 1000)
      return `| ${part.shard} | ${part.files.length} | ${tests} | ${seconds} s |`
    })
  return [
    `## ${errors.length ? 'Reprovado' : 'Aprovado'} (${evidence.plan.mode}, ${evidence.platform})`,
    `Tempo desde o plano: ${minutes.toFixed(1)} min.`,
    ...(minutes > 8 ? ['> **Aviso:** passou de 8 minutos. Revise a divisão dos testes.'] : []),
    ...errors.map((error) => '- ' + error),
    ...(rows.length
      ? ['', '| Parte | Arquivos | Testes | Soma |', '|---|---|---|---|', ...rows]
      : []),
  ].join('\n')
}

async function main(env: NodeJS.ProcessEnv) {
  // Node runs this file without the compiler, so the sibling is loaded by its real name.
  // type rationale: the same module that the other scripts import.
  const plans = (await import(String(new URL('./plan.ts', import.meta.url)))) as Plans
  const all = globSync('tests/**/*.test.ts').map((file) => file.replaceAll('\\', '/'))
  const evidence: Evidence = {
    plan: plans.unpack(env.PLAN || '{"mode":"completo","tests":"all","shards":[]}'),
    platform: env.QA_PLATFORM === 'windows' ? 'windows' : 'linux',
    // type rationale: the needs context that GitHub serializes.
    needs: JSON.parse(env.NEEDS ?? '{}') as Evidence['needs'],
    manifests: manifestsIn('artifacts/ci'),
    tests: all,
  }
  const errors = verify(evidence)
  const minutes = (Date.now() - Number(env.STARTED || Date.now())) / 60_000
  const text = summary(evidence, errors, minutes)
  console.log(text)
  if (minutes > 8) console.log('::warning::A CI passou de 8 minutos (' + minutes.toFixed(1) + ').')
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text + '\n')
  if (errors.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.env)
