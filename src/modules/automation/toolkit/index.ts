import { lstatSync, readFileSync, writeFileSync } from 'node:fs'

import { decode, externalPath, projectDirectory } from './files.js'
import { assertRecovered, promote, recover, rollback } from './journal.js'
import type { Preview } from './plan.js'
import { planReference, previewProject } from './plan.js'
import { rehearse, verifyRehearsal } from './rehearsal.js'
import { initialTools, parseVersion, serialize } from './release.js'

export { initialTools }

const COMMANDS = {
  preview: ['--project', '--version', '--plan'],
  rehearse: ['--project', '--plan', '--copy'],
  apply: ['--project', '--plan', '--copy'],
  rollback: ['--project'],
  recover: ['--project'],
} as const

function commandName(value: string | undefined): value is keyof typeof COMMANDS {
  return !!value && Object.hasOwn(COMMANDS, value)
}

function options(args: string[], allowed: readonly string[]) {
  const values = new Map<string, string>()
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]
    const value = args[index + 1]
    if (
      !flag ||
      !allowed.includes(flag) ||
      !value?.trim() ||
      value.startsWith('--') ||
      values.has(flag)
    )
      throw new Error('Unexpected or incomplete toolkit argument: ' + flag)
    values.set(flag, value)
  }
  return values
}

function required(values: Map<string, string>, flag: string) {
  const value = values.get(flag)
  if (!value) throw new Error('Toolkit command requires ' + flag)
  return value
}

function readPlan(path: string, project: string) {
  const metadata = lstatSync(path)
  if (!metadata.isFile() || metadata.size > 64 * 1024)
    throw new Error('Choose a toolkit plan file created by preview')
  return planReference(decode(readFileSync(path)), project)
}

type ToolkitResult =
  | (Preview & { plan?: string })
  | (ReturnType<typeof promote> & ReturnType<typeof verifyRehearsal>)
  | ReturnType<typeof rehearse>
  | ReturnType<typeof recover>
  | ReturnType<typeof rollback>

/** Update tools only inside an explicitly selected automation project. */
export function toolkitCommand(cwd: string, [operation, ...args]: string[]): ToolkitResult {
  if (!commandName(operation))
    throw new Error('Expected tools preview|rehearse|apply|rollback|recover --project DIRECTORY')
  const values = options(args, COMMANDS[operation])
  const { root, profile, adoption } = projectDirectory(cwd, required(values, '--project'))
  if (operation === 'recover') return recover(root, profile)
  if (operation === 'rollback') return rollback(root, profile)
  assertRecovered(root, profile)
  if (operation === 'preview') {
    const target = parseVersion(required(values, '--version'))
    const result = previewProject(root, profile, target)
    const path = values.get('--plan')
    if (!path) return result
    const plan = externalPath(cwd, root, path)
    const reference = { schema: 1, project: root, target, fingerprint: result.fingerprint }
    writeFileSync(plan, serialize(reference), { flag: 'wx' })
    return { ...result, plan }
  }
  const plan = externalPath(cwd, root, required(values, '--plan'))
  const copy = externalPath(cwd, root, required(values, '--copy'))
  const { target, fingerprint } = readPlan(plan, root)
  const location = { root, copy, runnerRequired: adoption === undefined }
  if (operation === 'rehearse')
    return rehearse(location, previewProject(root, profile, target), fingerprint)
  const approval = verifyRehearsal(location, profile, { target, fingerprint })
  return { ...promote(root, profile, target, fingerprint), ...approval }
}
