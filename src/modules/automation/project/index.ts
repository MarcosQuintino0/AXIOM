import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { planAutomation } from '../decision/index.js'
import { readAutomationJson } from '../json.js'
import { checkAcceptance, invalidAcceptance } from './acceptance.js'
import { beforeClickSubject, checkControl, controlSubject, scenarioIdentity } from './control.js'
import { projectLayout, type SuiteLayout } from './helper-path.js'
import { type ApiScript, parseScript, profileOf, slug } from './input.js'
import { matchesReadback, supportsEntity, supportsReadback } from './readback.js'
import { renderApi, renderWeb } from './render.js'
import { renderPortugueseApi } from './render-portuguese.js'
import { scaffold } from './scaffold.js'
import { writeSpec } from './spec-files.js'
import {
  initializeWorkspace,
  markProject,
  openProject,
  openWorkspace,
  projectPolicy,
  withProjectLock,
} from './workspace.js'

function createProject(
  workspace: string,
  inputProfile: string,
  inputName: string,
  options: { withData: boolean; inputProduct: string; policy: ReturnType<typeof projectPolicy> },
) {
  const { inputProduct, policy } = options
  const profile = profileOf(inputProfile)
  const name = slug(inputName, 'project name')
  const product = slug(inputProduct, 'product')
  const paths = scaffold(profile, name, product, options.withData)
  const project = join(workspace, name)
  mkdirSync(project)
  for (const [path, contents] of Object.entries(paths)) {
    const destination = join(project, path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, contents, { flag: 'wx' })
  }
  markProject(project, { name, profile, product, ...policy })
  return {
    project,
    product,
    profile,
    ...policy,
    files: Object.keys(paths).length + 1,
  }
}

type Approval = Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>
type Script = ReturnType<typeof parseScript>
type Project = ReturnType<typeof openProject>
interface Request {
  name: string
  facts: string
  scriptFile: string
  controlFile: string | undefined
  preview: boolean
}

function preview(approval: Approval, script: Script, suite: Project, name: string) {
  const { product, profile, controlToken } = suite
  const testRevision = scenarioIdentity(approval, script, profile, name)
  const subject = controlSubject(approval)
  const beforeClick = beforeClickSubject(script, subject)
  const operation =
    script.layer === 'frontend'
      ? { actions: script.actions, ...(beforeClick && { beforeClick }) }
      : {
          setup: script.setup,
          request: script.request,
          ...(approval.entity && { entity: { ...subject, field: approval.entity.field } }),
          ...(approval.readback && { readback: approval.readback }),
        }
  return {
    decision: 'preview',
    scenarioToken: testRevision,
    probe: {
      project: name,
      profile,
      product,
      caseId: approval.id,
      subject,
      operation,
      testRevision,
      delivery: controlToken,
      ...(suite.controlDelivery && {
        organization: suite.controlDelivery.organization,
        environment: suite.controlDelivery.environment,
      }),
    },
  }
}

function controlFor(
  approval: Approval,
  script: Script,
  suite: Project,
  { name, controlFile: file }: Request,
) {
  const { profile, controlToken } = suite
  if (!controlToken) {
    check(
      file === undefined,
      'Create the project with a controlToken before supplying control evidence',
    )
    return { decision: 'automate', reason: 'no-pinned-control' }
  }
  if (!file) return { decision: 'blocked', reason: 'control-required' }
  const scenarioToken = scenarioIdentity(approval, script, profile, name)
  const acceptance = suite.review
    ? checkAcceptance(suite.project, scenarioToken, approval, { diagnostics: true })
    : undefined
  if (acceptance && acceptance.decision !== 'automate') return acceptance
  const batch = readAutomationJson(file)
  return {
    ...checkControl(
      approval,
      script,
      { profile, projectName: name, controlToken, controlDelivery: suite.controlDelivery },
      batch,
    ),
    controlToken,
    scopeVerification: suite.controlDelivery ? 'manifest' : 'token-only',
    scenarioToken,
    ...(acceptance && {
      acceptanceHash: acceptance.acceptanceHash,
      ...(acceptance.correctionHash && { correctionHash: acceptance.correctionHash }),
    }),
    evidenceHash: digest(JSON.stringify(batch)),
  }
}

function correctionIsCurrent(
  project: string,
  approval: Approval,
  control: ReturnType<typeof controlFor>,
) {
  if (!('correctionHash' in control) || !control.correctionHash) return true
  const { scenarioToken, acceptanceHash, correctionHash } = control
  const current = checkAcceptance(project, scenarioToken, approval)
  return (
    current.decision === 'automate' &&
    current.acceptanceHash === acceptanceHash &&
    current.correctionHash === correctionHash
  )
}

function planForProject(root: string, facts: string, { product, profile }: Project) {
  const approval = planAutomation(readAutomationJson(resolve(root, facts)))
  check(product === approval.product, 'Approved facts belong to a different product')
  check(
    (profile === 'api') === (approval.layer === 'backend'),
    'Approved facts belong to a different layer',
  )
  return approval
}

function validateScript(approval: Approval, script: Script, project: string) {
  if (script.layer === 'frontend')
    check(
      typeof approval.expected === 'string',
      'Browser text requires an approved string expectation',
    )
  if (!matchesReadback(approval, script)) return 'readback-operation-mismatch'
  if (approval.entity && !supportsEntity(project)) return 'entity-support-required'
  if (approval.readback && !supportsReadback(project)) return 'readback-support-required'
  return undefined
}

function needsReviewedSuite(approval: Approval, suite: Project) {
  return (
    (approval.requiresReview || approval.resolutionToken || approval.readback || approval.entity) &&
    suite.review !== 'reviewed'
  )
}

function generateSpec(root: string, workspace: string, input: Request) {
  const { name, facts, scriptFile } = input
  const suite = openProject(workspace, name)
  const { project, product, profile } = suite
  const approval = planForProject(root, facts, suite)
  const { decision, id, reason } = approval
  if (decision !== 'automate') {
    if (decision === 'clarify' && approval.followUp)
      return { project, decision, id, reason, followUp: approval.followUp }
    return { project, decision, id, reason }
  }
  if (needsReviewedSuite(approval, suite))
    return { project, id, decision: 'blocked', reason: 'reviewed-project-required' }
  check(/^[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*$/.test(id), 'Case ID must be a single identifier')
  const script = parseScript(readAutomationJson(resolve(root, scriptFile)), profile)
  const problem = validateScript(approval, script, project)
  if (problem) return { project, id, decision: 'blocked', reason: problem }
  if (input.preview) return preview(approval, script, suite, name)
  const control = controlFor(approval, script, suite, input)
  if (control.decision !== 'automate') return { project, id, ...control }
  const source =
    profile === 'api' && script.layer === 'backend'
      ? apiSource(approval, script, project)
      : webSource(approval, script, suite)
  const written = withProjectLock(project, () => {
    if (!correctionIsCurrent(project, approval, control)) return undefined
    return writeSpec(project, profile, { ...script, id }, source)
  })
  if (!written) return { project, id, ...invalidAcceptance({ category: 'file-changed' }) }
  return {
    project,
    product,
    profile,
    ...written,
    draft: true,
    ...(approval.resolutionToken && {
      resolutionToken: approval.resolutionToken,
      rulingToken: approval.rulingToken,
    }),
    control,
    decision,
    id,
    criterion: approval.criterion,
    revision: approval.revision,
  }
}

function supportsCapture(project: string, { support }: SuiteLayout) {
  return existsSync(join(project, support, 'comparison-writer.ts'))
}

function apiSource(approval: Approval, script: ApiScript, project: string) {
  const layout = projectLayout(project, 'api')
  return layout.portuguese
    ? renderPortugueseApi(approval, script)
    : renderApi(approval, script, supportsCapture(project, layout))
}

function webSource(approval: Approval, script: Script, { profile, project }: Project) {
  check(profile !== 'api' && script.layer === 'frontend', 'Expected a browser profile and script')
  const layout = projectLayout(project, profile)
  return renderWeb(profile, approval, script, supportsCapture(project, layout))
}

function checkArguments(args: string[]) {
  check(
    args.length === 5 ||
      (args.length === 6 && args[5] && args[0] !== 'preview') ||
      (args.length === 7 && args[0] === 'create' && args[5] && args[6] === 'reviewed'),
    'Expected project create WORKSPACE PROFILE NAME PRODUCT [DELIVERY.json|CONTROL_TOKEN [reviewed]] or project preview|generate WORKSPACE NAME FACTS.json SCRIPT.json [CONTROL.json]',
  )
}

/** Create isolated automation projects and generate cases only from freshly planned facts. */
export function projectCommand(root: string, parameters: string[]) {
  const withData = parameters.at(-1) === '--with-data'
  if (withData)
    check(
      parameters[0] === 'create' && parameters[2] === 'api',
      'Use --with-data for API projects only',
    )
  const args = withData ? parameters.slice(0, -1) : parameters
  const [action, inputWorkspace, first, second, third, fourth] = args
  check(inputWorkspace, 'Expected project init|create|preview|generate WORKSPACE')
  if (action === 'init') {
    check(args.length === 2, 'Expected project init WORKSPACE')
    return initializeWorkspace(root, inputWorkspace)
  }
  checkArguments(args)
  check(first && second && third, 'Missing project parameters')
  const workspace = openWorkspace(root, inputWorkspace)
  if (action === 'create')
    return createProject(workspace, first, second, {
      withData,
      inputProduct: third,
      policy: projectPolicy(root, third, fourth, args[6]),
    })
  check(
    action === 'generate' || action === 'preview',
    'Expected project init|create|preview|generate WORKSPACE',
  )
  return generateSpec(root, workspace, {
    name: first,
    facts: second,
    scriptFile: third,
    preview: action === 'preview',
    controlFile: fourth ? resolve(root, fourth) : undefined,
  })
}
