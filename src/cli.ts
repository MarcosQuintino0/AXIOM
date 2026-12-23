#!/usr/bin/env node
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { actionDocumentation, help, skill, version } from './cli/documentation.js'
import { readBody } from './cli/input.js'
import { runWorkspaceCommand } from './cli/workspace.js'

type KnownResults = {
  status: import('./core/types.js').RunState
  dashboard: ReturnType<typeof import('./modules/dashboard.js').snapshot>
  cost: ReturnType<typeof import('./modules/metrics.js').cost>
  recall: Awaited<ReturnType<typeof import('./modules/library.js').recall>>
  next: ReturnType<typeof import('./modules/planning.js').schedule>
  plan: Awaited<ReturnType<typeof import('./cli/planning.js').planCommand>>
  preflight: ReturnType<typeof import('./modules/investigation.js').preflight>
  run: { id: string; status: string; error?: unknown }
  replay: { id: string; status: string; error?: unknown }
  close: {
    id: string
    report: string
    guides: string[]
    findings: number
    executions: number
    productReceipt?:
      | import('./modules/product/journal.js').JournalResult
      | { status: 'unavailable'; reportClosed: true }
  }
}

type TextCommand = 'help' | 'actions' | 'skill' | 'orient' | 'read' | 'brief' | '--version'

async function centerCommand(root: string, file?: string) {
  const { center } = await import('./modules/center.js')
  const result = await center(root, readBody(file))
  return 'url' in result ? result.url : result
}

/** Dispatch a command relative to a QA workspace. Only the process adapter writes stdout. */
export function main(root: string, args: [TextCommand, ...string[]]): Promise<string>
export function main(
  root: string,
  args: ['digest', string],
): Promise<ReturnType<typeof import('./modules/team.js').evidenceSummary>>
export function main<Command extends keyof KnownResults>(
  root: string,
  args: [Command, ...string[]],
): Promise<KnownResults[Command]>
/** Dispatch a command with the caller's expected result shape. */
export function main<T = unknown>(root: string, args: string[]): Promise<T>
export async function main(root: string, [requested, ...parameters]: string[]): Promise<unknown> {
  const command = commandName(requested)
  const [argument, detail] = parameters
  if (command === 'product-data') {
    const { productData } = await import('./cli/product/data.js')
    return productData(root, parameters)
  }
  if (command === 'product-sync') return syncLocal(root, parameters)
  if (command === 'product') {
    const { productCommand } = await import('./cli/product/index.js')
    return productCommand(root, parameters)
  }
  if (command === 'automation') {
    const { automationCommand } = await import('./modules/automation/index.js')
    return automationCommand(root, parameters)
  }
  if (command === 'product-map') {
    const { productMapCommand } = await import('./modules/product-map/index.js')
    return productMapCommand(root, parameters)
  }
  if (command === 'help') return help()
  if (command === '--version') return version()
  if (command === 'skill') return skill()
  if (command === 'actions') return actionDocumentation(argument)
  if (command === 'center') return centerCommand(root, argument)
  // Areas with their own stages, then the commands of the QA workspace.
  const areaCommand = async () => {
    if (command === 'seguranca')
      return (await import('./cli/security.js')).securityCommand(parameters, root)
    if (command === 'performance')
      return (await import('./cli/performance.js')).performanceCommand(parameters, root)
    return runWorkspaceCommand(root, command, argument, detail)
  }
  return areaCommand()
}

const contextStreamArguments = ['context', '--batch', '--stdin']

function requestsContextStream(args: string[]) {
  return (
    args.length === contextStreamArguments.length &&
    contextStreamArguments.every((value, index) => args[index] === value)
  )
}

async function handleStream(root: string, args: string[]) {
  if (args[0] === 'assist') {
    const { serve } = await import('./cli/assist.js')
    return serve(root, args.slice(1), process.stdin, process.stdout)
  }
  const channel = args.length === 2 && args[1] === '--stdin' ? args[0] : undefined
  if (channel === 'experiments') {
    const { streamExperiments } = await import('./cli/experiment-stream.js')
    return streamExperiments(root, process.stdin, process.stdout)
  }
  if (channel === 'sources' || requestsContextStream(args)) {
    const { streamContext } = await import('./cli/context-stream.js')
    return streamContext(
      root,
      process.stdin,
      process.stdout,
      channel === 'sources' ? 'sources' : 'batch',
    )
  }
  return undefined
}

/** Print a command result or report a failure through stderr and the process exit code. */
export async function cli(root: string, args: string[]) {
  try {
    const streamed = await handleStream(root, args)
    if (streamed !== undefined) {
      if (!streamed) process.exitCode = 1
      return
    }
    const result = await main<unknown>(root, args)
    console.log(typeof result === 'string' ? result : JSON.stringify(result))
    if (typeof result === 'string' && /^\d+ problema\(s\):/.test(result)) process.exitCode = 1
  } catch (error) {
    console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
    process.exitCode = 1
  }
}

/** Share argument handling between the installed binary and the compatibility launcher. */
export async function runCli() {
  const argv = process.argv.slice(2)
  const root = argv[0] === '--root' ? resolve(argv.splice(0, 2)[1]!) : process.cwd()
  await cli(root, argv)
}

if (import.meta.main ?? resolve(process.argv[1] || '') === fileURLToPath(import.meta.url))
  await runCli()

async function syncLocal(root: string, parameters: string[]) {
  if (process.env.QA_OPERATIONAL !== '1' || parameters.length)
    throw new Error('Explicit operational setup required')
  const { syncSprints } = await import('./cli/product/evidence.js')
  return syncSprints(root)
}

function commandName(requested?: string) {
  return requested || 'help'
}
