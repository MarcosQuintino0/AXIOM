import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { isRecord } from '../src/contracts/record.js'
import { executionPaths } from './gates/protection.js'

const repo = 'MarcosQuintino0/QA-inteligence'
// Each workflow ends in one approval that fails when any job required by its plan did not pass.
const required = [
  ['Qualidade', 'Aprovação', '.github/workflows/ci.yml'],
  ['Qualidade Windows', 'Aprovação Windows', '.github/workflows/windows.yml'],
] as const
const workflows: string[] = required.map(([workflow]) => workflow)
// A change to what checks or integrates a PR is only integrated when it is named on purpose.
const gatePaths = [...executionPaths.map((path) => path + '/'), '.github/', 'quality/']
const gateFiles =
  /^(?:scripts\/(?:gates|coverage|documentation|tool-catalog)\/|scripts\/(?:integrar|quality-|check-|inspect-|architecture|records|tools|validar-)[^/]*$|tests\/contracts\/(?:governance|ci-)[^/]*$|[^/]+\.(?:json|jsonc|mjs)$|\.(?:prettier|markdownlint)[^/]*$)/
// Refreshed by a command from measured runs: a wrong value only makes a part slower.
const measured = 'quality/test-times.json'
const confirmGates = '--confirmar-gates'
const repairs = '--conserta-develop'
const readyLabel = 'pronto-para-integrar'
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
  labels: { name: string }[]
  statusCheckRollup: {
    workflowName?: string
    name?: string
    status?: string
    conclusion?: string
    startedAt?: string
    __typename: string
    state?: string
    detailsUrl?: string
  }[]
}

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

/** Check the reviewed head, target, status and CI evidence before integration. */
export function validate(pr: PullRequest, id: string, sha: string, files: WorkflowFiles) {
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
  requireThat(
    pr.labels.some((label) => label.name === readyLabel),
    'Falta o rótulo ' + readyLabel,
  )
  validateChecks(pr.statusCheckRollup, files)
}

type Check = PullRequest['statusCheckRollup'][number]
/** Workflow file of each Actions run of the reviewed commit, by run number. */
type WorkflowFiles = Map<string, string>

function fileOf(check: Check, files: WorkflowFiles) {
  return files.get(/\/actions\/runs\/(\d+)\//.exec(check.detailsUrl ?? '')?.[1] ?? '')
}

/** Two files may declare the same workflow name, and one would pose as the other. */
function refuseSharedNames(checks: Check[], files: WorkflowFiles) {
  const seen = new Map<string, string>()
  for (const check of checks) {
    const file = fileOf(check, files)
    if (!check.workflowName || !file) continue
    const first = seen.get(check.workflowName) ?? file
    requireThat(
      first === file,
      'Workflow "' + check.workflowName + '" repetido em ' + first + ' e ' + file,
    )
    seen.set(check.workflowName, file)
  }
}

/**
 * A label or a draft promotion runs a workflow again for the same commit. Only the latest run of
 * each job of the same workflow file counts, and runs that cannot be ordered remain duplicated.
 */
function latest(checks: Check[], files: WorkflowFiles) {
  const newer = (a: Check, b: Check) =>
    a.__typename === 'CheckRun' &&
    fileOf(a, files) !== undefined &&
    fileOf(a, files) === fileOf(b, files) &&
    a.name === b.name &&
    (a.startedAt ?? '') > (b.startedAt ?? '')
  return checks.filter((check) => !checks.some((other) => newer(other, check)))
}

function passed(check: Check) {
  if (check.__typename !== 'CheckRun') return check.state === 'SUCCESS'
  if (check.status !== 'COMPLETED') return false
  if (check.conclusion === 'SUCCESS') return true
  // The approvals already failed for any job that the plan required and did not run. A run
  // replaced by a newer one also leaves cancelled jobs behind, under names never repeated.
  if (!workflows.includes(check.workflowName ?? '')) return false
  return ['SKIPPED', 'CANCELLED'].includes(check.conclusion ?? '')
}

function validateChecks(all: Check[], files: WorkflowFiles) {
  refuseSharedNames(all, files)
  const checks = latest(all, files)
  for (const [workflow, job, file] of required) {
    const match = checks.filter((c) => c.workflowName === workflow && c.name === job)
    requireThat(
      match.length === 1 &&
        fileOf(match[0] ?? { __typename: '' }, files) === file &&
        match[0]?.status === 'COMPLETED' &&
        match[0]?.conclusion === 'SUCCESS',
      job + ' sem aprovação inequívoca para esta revisão',
    )
  }
  requireThat(checks.every(passed), 'Há verificações adicionais sem sucesso')
}

function isCheck(value: unknown): value is PullRequest['statusCheckRollup'][number] {
  const texts = ['workflowName', 'name', 'status', 'conclusion', 'startedAt', 'state']
  const fields = [...texts, 'detailsUrl']
  return (
    isRecord(value) &&
    typeof value.__typename === 'string' &&
    fields.every((field) => value[field] === undefined || typeof value[field] === 'string')
  )
}

function isLabelList(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every((label) => isRecord(label) && typeof label.name === 'string')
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
    isLabelList(value.labels) &&
    Array.isArray(value.statusCheckRollup) &&
    value.statusCheckRollup.every(isCheck)
  )
}

function gh(...args: string[]) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
}

function workflowFiles(run: typeof gh, sha: string): WorkflowFiles {
  const path = 'repos/' + repo + '/actions/runs?head_sha=' + sha + '&per_page=100'
  const query = '.workflow_runs[] | "\\(.id) \\(.path)"'
  const rows = run('api', path, '--paginate', '--jq', query).split('\n').filter(Boolean)
  // The path may carry the revision of a reusable workflow after an at sign.
  // type rationale: each row is the run number and the file, as asked from the API above.
  return new Map(rows.map((row) => row.split(/[ @]/) as [string, string]))
}

function changedGates(run: typeof gh, id: string) {
  const path = 'repos/' + repo + '/pulls/' + id + '/files?per_page=100'
  const query = '.[] | .filename, (.previous_filename // empty)'
  return run('api', path, '--paginate', '--jq', query)
    .split('\n')
    .filter((file) => file !== measured)
    .filter((file) => gatePaths.some((dir) => file.startsWith(dir)) || gateFiles.test(file))
}

/** Another session may integrate in the seconds between the last check and the merge. */
function sameTree(run: typeof gh, id: string, sha: string) {
  const merge = run('pr', 'view', id, '--repo', repo, '--json', 'mergeCommit', '--jq', '.[].oid')
  const [tested, integrated] = [sha, merge].map((commit) =>
    run('api', 'repos/' + repo + '/commits/' + commit, '--jq', '.commit.tree.sha'),
  )
  return tested === integrated
}

/** The merge already happened: a failed query is reported and never looks like a failed merge. */
function treeNotice(run: typeof gh, id: string, sha: string) {
  try {
    if (sameTree(run, id, sha)) return ''
    return '\nATENÇÃO: a develop avançou durante a integração e este conjunto não foi testado.'
  } catch {
    return '\nA integração foi feita, mas não consegui conferir se a develop avançou durante ela.'
  }
}

/** A merge on top of a broken develop hides which change broke it. A failed query also refuses. */
function healthyDevelop(run: typeof gh) {
  for (const [workflow, , file] of required) {
    const name = file.slice(file.lastIndexOf('/') + 1)
    const path = 'repos/' + repo + '/actions/workflows/' + name + '/runs'
    const query = '?branch=develop&event=push&status=completed&per_page=100'
    // A run replaced while waiting is cancelled and says nothing about the branch.
    const select = '.workflow_runs[] | select(.conclusion != "cancelled") | .conclusion'
    const [last] = run('api', path + query, '--jq', select).split('\n')
    requireThat(
      !last || last === 'success',
      'A última execução completa de "' +
        workflow +
        '" na develop falhou. Conserte antes ou, ' +
        'no PR que conserta, use ' +
        repairs,
    )
  }
}

function parse(args: string[]) {
  const [id = '', sha = '', ...options] = args
  requireThat(
    /^[1-9]\d*$/.test(id) &&
      /^[a-f0-9]{40}$/.test(sha) &&
      new Set(options).size === options.length &&
      options.every((option) => ['--integrar', confirmGates, repairs].includes(option)),
    'Uso: npm run integrar -- NUMERO SHA_COMPLETO [--integrar] [' +
      [confirmGates, repairs].join('] [') +
      ']',
  )
  return {
    id,
    sha,
    merge: options.includes('--integrar'),
    confirmed: options.includes(confirmGates),
    repair: options.includes(repairs),
  }
}

/** Recheck the GitHub head immediately before requesting a squash merge. Dry run by default. */
export function integrate(args: string[], run = gh) {
  const { id, sha, merge, confirmed, repair } = parse(args)
  const fields =
    'number,url,state,isDraft,headRefName,headRefOid,baseRefName,baseRefOid,isCrossRepository,mergeable,reviewDecision,labels,statusCheckRollup'
  const read = () => {
    const value: unknown = JSON.parse(run('pr', 'view', id, '--repo', repo, '--json', fields))
    requireThat(isPullRequest(value), 'Resposta de revisão inválida')
    return value
  }
  const review = () => {
    const pr = read()
    validate(pr, id, sha, workflowFiles(run, sha))
    if (!repair) healthyDevelop(run)
    return pr
  }
  // Compared with the branch itself, not with the base recorded in the PR: only a head that
  // contains develop squashes into the tree that the CI tested.
  const upToDate = () => {
    const path = 'repos/' + repo + '/compare/develop...' + sha
    requireThat(
      run('api', path, '--jq', '.status') === 'ahead',
      'Atualize a branch com develop e valide novamente',
    )
  }
  const first = review()
  upToDate()
  const gates = changedGates(run, id)
  requireThat(
    confirmed || !gates.length,
    'O PR muda o que o verifica. Revise e repita com ' + confirmGates + ': ' + gates.join(', '),
  )
  if (!merge) return 'Verificações aprovadas. Nenhuma alteração efetuada.'
  const current = review()
  requireThat(
    current.baseRefOid === first.baseRefOid && current.headRefName === first.headRefName,
    'A base ou a origem mudou. Reavalie o PR',
  )
  upToDate()
  run('pr', 'merge', id, '--repo', repo, '--squash', '--match-head-commit', sha)
  const merged = read()
  requireThat(
    merged.state === 'MERGED' && merged.baseRefName === 'develop' && merged.headRefOid === sha,
    'Integração não confirmada. Confira o estado remoto antes de repetir',
  )
  return 'Integrado em develop · ' + merged.url + treeNotice(run, id, sha)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(integrate(process.argv.slice(2)))
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  }
}
