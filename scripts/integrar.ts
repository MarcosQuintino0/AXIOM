import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { isRecord } from '../src/contracts/record.js'

const repo = 'MarcosQuintino0/QA-inteligence'
const required = [
  ['Qualidade', 'Testes'],
  ['Qualidade', 'Windows'],
  ['Qualidade', 'Estática Linux'],
  ['Qualidade', 'Estática Windows'],
  ['Contrato das skills', 'Skills'],
]
const branch = /^codex\/(feature|improvement|fix|experiment|refactor|docs|release)\/[\w./-]+$/

interface PullRequest {
  number: number
  url: string
  isCrossRepository: boolean
  headRefName: string
  baseRefName: string
  state: string
  isDraft: boolean
  mergeable: string
  reviewDecision?: string
  headRefOid: string
  baseRefOid: string
  statusCheckRollup: {
    workflowName?: string
    name?: string
    status?: string
    conclusion?: string
    __typename: string
    state?: string
  }[]
}

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

/** Check the reviewed head, target, status and CI evidence before integration. */
export function validate(pr: PullRequest, id: string, sha: string) {
  requireThat(
    pr.number === Number(id) &&
      pr.url === 'https://github.com/' + repo + '/pull/' + id &&
      pr.isCrossRepository === false &&
      branch.test(pr.headRefName),
    'Origem fora do fluxo autorizado',
  )
  requireThat(pr.baseRefName === 'develop', 'Somente PRs para develop')
  requireThat(
    pr.state === 'OPEN' && pr.isDraft === false && pr.mergeable === 'MERGEABLE',
    'PR fechado, em rascunho, em análise ou com conflitos',
  )
  requireThat(
    !pr.reviewDecision || pr.reviewDecision === 'APPROVED',
    'Revisão pendente ou com objeções',
  )
  requireThat(pr.headRefOid === sha, 'O commit mudou. Revise novamente')
  validateChecks(pr.statusCheckRollup)
}

function validateChecks(checks: PullRequest['statusCheckRollup']) {
  for (const [workflow, job] of required) {
    const match = checks.filter((c) => c.workflowName === workflow && c.name === job)
    requireThat(
      match.length === 1 && match[0]?.status === 'COMPLETED' && match[0]?.conclusion === 'SUCCESS',
      job + ' sem aprovação inequívoca para esta revisão',
    )
  }
  for (const check of checks) {
    requireThat(
      check.__typename === 'CheckRun'
        ? check.status === 'COMPLETED' && check.conclusion === 'SUCCESS'
        : check.state === 'SUCCESS',
      'Há verificações adicionais sem sucesso',
    )
  }
}

function isCheck(value: unknown): value is PullRequest['statusCheckRollup'][number] {
  const fields = ['workflowName', 'name', 'status', 'conclusion', 'state']
  return (
    isRecord(value) &&
    typeof value.__typename === 'string' &&
    fields.every((field) => value[field] === undefined || typeof value[field] === 'string')
  )
}

function isPullRequest(value: unknown): value is PullRequest {
  if (!isRecord(value)) return false
  const requiredText = [
    'url',
    'headRefName',
    'baseRefName',
    'state',
    'mergeable',
    'headRefOid',
    'baseRefOid',
  ]
  return (
    requiredText.every((field) => typeof value[field] === 'string') &&
    typeof value.baseRefOid === 'string' &&
    /^[a-f0-9]{40}$/.test(value.baseRefOid) &&
    typeof value.number === 'number' &&
    typeof value.isDraft === 'boolean' &&
    typeof value.isCrossRepository === 'boolean' &&
    (value.reviewDecision === undefined || typeof value.reviewDecision === 'string') &&
    Array.isArray(value.statusCheckRollup) &&
    value.statusCheckRollup.every(isCheck)
  )
}

function gh(...args: string[]) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
}

/** Recheck the GitHub head immediately before requesting a squash merge. Dry run by default. */
export function integrate(args: string[], run = gh) {
  const [id = '', sha = '', option] = args
  requireThat(
    /^[1-9]\d*$/.test(id) &&
      /^[a-f0-9]{40}$/.test(sha) &&
      (args.length === 2 || (args.length === 3 && option === '--integrar')),
    'Uso: npm run integrar -- NUMERO SHA_COMPLETO [--integrar]',
  )
  const fields =
    'number,url,state,isDraft,headRefName,headRefOid,baseRefName,baseRefOid,isCrossRepository,mergeable,reviewDecision,statusCheckRollup'
  const read = () => {
    const value: unknown = JSON.parse(run('pr', 'view', id, '--repo', repo, '--json', fields))
    requireThat(isPullRequest(value), 'Resposta de revisão inválida')
    return value
  }
  const first = read()
  validate(first, id, sha)
  const comparison = run(
    'api',
    'repos/' + repo + '/compare/' + first.baseRefOid + '...' + sha,
    '--jq',
    '.status',
  )
  requireThat(comparison === 'ahead', 'Atualize a branch com develop e valide novamente')
  if (!option) return 'Verificações aprovadas. Nenhuma alteração efetuada.'
  const current = read()
  validate(current, id, sha)
  requireThat(
    current.baseRefOid === first.baseRefOid && current.headRefName === first.headRefName,
    'A base ou a origem mudou. Reavalie o PR',
  )
  run('pr', 'merge', id, '--repo', repo, '--squash', '--match-head-commit', sha)
  const merged = read()
  requireThat(
    merged.state === 'MERGED' && merged.baseRefName === 'develop' && merged.headRefOid === sha,
    'Integração não confirmada. Confira o estado remoto antes de repetir',
  )
  return 'Integrado em develop · ' + merged.url
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(integrate(process.argv.slice(2)))
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  }
}
