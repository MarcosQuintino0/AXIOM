import { existsSync, lstatSync, mkdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { deliveryIdentity } from '../delivery.js'
import { readAutomationJson } from '../json.js'
import { profileOf, slug } from './input.js'

const workspaceMarker = '.qa-automation-workspace.json'
const projectMarker = '.qa-automation-project.json'

function samePath(first: string, second: string) {
  return process.platform === 'win32'
    ? first.toLowerCase() === second.toLowerCase()
    : first === second
}

function within(parent: string, path: string) {
  const trail = relative(parent, path)
  return trail === '' || (trail !== '..' && !trail.startsWith('..' + sep) && !isAbsolute(trail))
}

function outsideRepositories(path: string) {
  for (let current = path; ; current = dirname(current)) {
    check(!existsSync(join(current, '.git')), 'Use an automation workspace outside repositories')
    if (current === dirname(current)) return
  }
}

function absoluteWorkspace(root: string, input: string) {
  const drivePath = process.platform !== 'win32' || /^[A-Za-z]:[\\/]/.test(input)
  check(isAbsolute(input) && drivePath, 'Use an absolute local automation workspace path')
  const path = resolve(input)
  check(
    !within(resolve(root), path),
    'Use an automation workspace outside the QA Intelligence root',
  )
  outsideRepositories(path)
  return path
}

/** Ensure a directory is physically at its declared path before allowing writes. */
export function plainDirectory(path: string): void {
  check(lstatSync(path).isDirectory(), 'Expected a real directory: ' + path)
  check(samePath(realpathSync(path), path), 'Directory resolves through an alias: ' + path)
}

function marker(path: string) {
  check(lstatSync(path).isFile(), 'Expected a regular automation marker: ' + path)
  const input = readAutomationJson(path)
  check(isRecord(input) && input.schema === 1, 'Invalid automation marker: ' + path)
  return input
}

/** Claim a new directory dedicated to automation, without adopting existing paths. */
export function initializeWorkspace(root: string, input: string) {
  const workspace = absoluteWorkspace(root, input)
  plainDirectory(dirname(workspace))
  mkdirSync(workspace)
  writeFileSync(join(workspace, workspaceMarker), '{ "schema": 1 }\n', { flag: 'wx' })
  return { workspace }
}

/** Require an initialized workspace at an explicit, verified local path. */
export function openWorkspace(root: string, input: string) {
  const workspace = absoluteWorkspace(root, input)
  plainDirectory(workspace)
  marker(join(workspace, workspaceMarker))
  return workspace
}

/** A configured control must be a deployment fingerprint, never a version label. */
function pinnedControl(value: unknown) {
  if (value === undefined) return undefined
  check(
    typeof value === 'string' && /^qa1-[0-9a-f]{64}$/.test(value),
    'Expected a valid controlToken from automation identity',
  )
  return value
}

interface ControlDeclaration {
  product: unknown
  controlDelivery?: unknown
  controlMode?: unknown
}

function checkDeclaration(source: ControlDeclaration, token?: string) {
  const { product, controlDelivery, controlMode } = source
  if (controlMode === undefined && controlDelivery === undefined) return {}
  check(controlMode === 'manifest' && controlDelivery !== undefined, 'Incomplete control manifest')
  const identity = deliveryIdentity(controlDelivery)
  check(identity.token === token, 'Control manifest does not match the pinned controlToken')
  check(identity.delivery.product === product, 'Control manifest belongs to another product')
  return { controlMode: 'manifest' as const, controlDelivery: identity.delivery }
}

/** Validate the embedded deployment each time the project marker is read. */
export function controlPolicy(token: unknown, review: unknown, source: ControlDeclaration) {
  const controlToken = pinnedControl(token)
  check(
    review === undefined || (review === 'reviewed' && controlToken),
    'Expected a controlToken followed by reviewed',
  )
  return {
    ...checkDeclaration(source, controlToken),
    ...(controlToken && { controlToken }),
    ...(review === 'reviewed' && { review: 'reviewed' as const }),
  }
}

/** Read a deployment once at creation time. Token-only projects stay usable without inferring a scope. */
export function projectPolicy(root: string, product: string, reference?: string, review?: string) {
  if (!reference?.endsWith('.json')) return controlPolicy(reference, review, { product })
  const { token, delivery } = deliveryIdentity(readAutomationJson(resolve(root, reference)))
  return controlPolicy(token, review, {
    product,
    controlMode: 'manifest',
    controlDelivery: delivery,
  })
}

/** Check the identity and boundaries of the named automation project. */
export function openProject(workspace: string, name: string) {
  const project = join(workspace, slug(name, 'project name'))
  plainDirectory(project)
  const data = marker(join(project, projectMarker))
  check(data.name === name, 'Project name does not match its marker')
  return {
    project,
    product: slug(data.product, 'product'),
    profile: profileOf(data.profile),
    ...controlPolicy(data.controlToken, data.review, {
      product: data.product,
      controlDelivery: data.controlDelivery,
      controlMode: data.controlMode,
    }),
  }
}

/** Publish identity last so partial scaffolding cannot be opened as a project. */
export function markProject(
  project: string,
  identity: {
    name: string
    profile: string
    product: string
  } & ReturnType<typeof controlPolicy>,
) {
  const value = JSON.stringify({ schema: 1, ...identity }, null, 2) + '\n'
  writeFileSync(join(project, projectMarker), value, { flag: 'wx' })
}

/** Serialize spec writes, including checks for duplicate case IDs. */
export function withProjectLock<T>(project: string, write: () => T) {
  const lock = join(project, '.qa-automation-writing')
  writeFileSync(lock, '', { flag: 'wx' })
  try {
    return write()
  } finally {
    unlinkSync(lock)
  }
}
