import { join } from 'node:path'

import { redact, safeRelative } from '../context/safety.js'
import { policy } from '../core/policy.js'
import { loadMission } from '../core/session/mission.js'
import { type ToolUse, withRun } from '../core/session/transaction.js'
import { isRecord, requireThat } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { collectContext, maxAdditionalFiles, readDocuments, readSource } from './context.js'

const invalid = 'Invalid arguments'
type Fields = Record<string, unknown>
type Name = ToolUse['tool']
const maxPlans = 16
const text = { type: 'string', minLength: 1 }
const terms = { type: 'array', items: text, minItems: 1, maxItems: 16, uniqueItems: true }
const also = { ...terms, maxItems: maxAdditionalFiles }
const line = { type: 'integer', minimum: 1 }

function tool(name: Name, description: string, properties: Fields) {
  const required = Object.keys(properties).filter((key) => key !== 'line' && key !== 'also')
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
      ...(name === 'read' ? { not: { required: ['line', 'also'] } } : {}),
    },
  }
}

function catalogue(plans: string[]) {
  const tools = [
    tool('orient', 'Abrir missão e listar fontes autorizadas.', {}),
    tool(
      'read',
      'Ler caminhos declarados com linhas numeradas. Para documentos curtos, agrupe em file e also. Use line só com file.',
      { file: text, line, also },
    ),
    tool('lookup', 'Buscar termos exatos em lote nas fontes da missão. Confira lacunas.', {
      terms,
    }),
    tool('context', 'Pesquisar por assunto nas fontes da missão. Pode omitir exceções.', {
      query: text,
    }),
  ]
  if (plans.length)
    tools.push(
      tool(
        'run',
        'Executar roteiro local aprovado apenas a pedido. Pode alterar dados do laboratório.',
        { plan: { ...text, enum: plans } },
      ),
      tool('replay', 'Reproduzir roteiro desta conexão apenas a pedido e com estado adequado.', {
        id: { ...text, pattern: '^E[1-9][0-9]*$' },
      }),
    )
  return tools
}

async function permissions(root: string, args: string[]) {
  requireThat(
    args[0] === '--stdio' && args.length % 2 === 1 && args.length <= 1 + 2 * maxPlans,
    invalid,
  )
  const plans = new Map<string, string>()
  if (args.length === 1) return plans
  const { planPath, readPlan } = await import('./experiment-stream.js')
  for (let i = 1; i < args.length; i += 2) {
    const file = planPath(args[i + 1])
    requireThat(args[i] === '--plan' && !plans.has(file), invalid)
    plans.set(file, digest(JSON.stringify(await readPlan(root, file))))
  }
  return plans
}

function value(args: Fields, key: string) {
  const field = args[key]
  requireThat(typeof field === 'string' && field.trim() && Object.keys(args).length === 1, invalid)
  return field
}

function overview({ mission }: RunContext) {
  const allowed = (path: string) => safeRelative(path) && redact(path) === path
  const { prompt = '', documents = [], sources = [] } = mission
  const files = documents.filter(allowed)
  const code = sources.filter(allowed)
  const omittedPaths = documents.length + sources.length - files.length - code.length
  return {
    prompt: redact(prompt),
    documents: files,
    sources: code,
    ...(omittedPaths ? { omittedPaths } : {}),
  }
}

async function readDocument(ctx: RunContext, args: Fields) {
  if (Object.hasOwn(args, 'also')) {
    requireThat(Object.keys(args).length === 2 && Object.hasOwn(args, 'file'), invalid)
    // The complete files were already redacted before numbering, exactly as for a single read.
    return JSON.stringify(await readDocuments(ctx, args.file, args.also))
  }
  const start = args.line === undefined ? 1 : args.line
  requireThat(typeof start === 'number' && Number.isSafeInteger(start) && start > 0, invalid)
  requireThat(
    Object.keys(args).every((k) => k === 'line' || k === 'file') && typeof args.file === 'string',
    invalid,
  )
  return readSource(ctx, args.file, String(start))
}

function consult(ctx: RunContext, name: Name, args: Fields) {
  if (name === 'read') return readDocument(ctx, args)
  if (name === 'lookup') {
    requireThat(Object.keys(args).length === 1 && Array.isArray(args.terms), invalid)
    return collectContext(ctx, '--batch', args)
  }
  if (name === 'context') {
    const query = value(args, 'query')
    requireThat(query !== '--batch' && !process.env.QA_ZOHO_CONFIG, invalid)
    return collectContext(ctx, query)
  }
  requireThat(name === 'orient' && !Object.keys(args).length, invalid)
  return overview(ctx)
}

function runner(root: string, plans: Map<string, string>) {
  const ids = new Map<string, string>()
  return async (ctx: RunContext, name: Name, args: Fields) => {
    const { executeInput, replayCommand } = await import('./execution.js')
    if (name === 'replay') {
      const id = value(args, 'id')
      const original = ctx.state.runs.find((r) => r.id === id)
      requireThat(original && ids.has(id) && original.planHash === ids.get(id), invalid)
      return replayCommand(ctx, id)
    }
    const file = value(args, 'plan')
    requireThat(plans.has(file), invalid)
    const { readPlan } = await import('./experiment-stream.js')
    const plan = await readPlan(root, file)
    requireThat(plans.get(file) === digest(JSON.stringify(plan)), invalid)
    const result = await executeInput(ctx, plan)
    const recorded = ctx.state.runs.at(-1)
    if (result.id && recorded?.id === result.id && recorded.planHash)
      ids.set(result.id, recorded.planHash)
    return result
  }
}

function bind(hash: string) {
  let session: string | undefined
  return (actual: string, id: string) => {
    requireThat(actual === hash, 'Mission changed')
    session ??= id
    requireThat(id === session, 'Session changed')
  }
}

/** Pin plans and mission at startup. Each dispatch still locks and reloads the workspace. */
export async function connect(root: string, args: string[]) {
  const { mission, hash } = loadMission(join(root, 'mission.json'))
  policy(mission)
  const plans = await permissions(root, args)
  const tools = catalogue([...plans.keys()])
  const check = bind(hash)
  const run = runner(root, plans)
  let reused = false
  let blocked = false
  async function call(name: Name, input: unknown) {
    const execute = name === 'run' || name === 'replay'
    const info: ToolUse = { tool: name, channel: 'mcp', reused }
    reused = true
    const result = await withRun<unknown>(
      root,
      name === 'lookup' ? 'context' : name,
      async (ctx) => {
        policy(ctx.mission)
        requireThat(isRecord(input), invalid)
        if (!execute) return consult(ctx, name, input)
        requireThat(!blocked, invalid)
        const outcome = await run(ctx, name, input)
        requireThat(outcome.status !== 'error', 'Execution interrupted')
        return outcome
      },
      { usage: info, verify: check },
    )
    return typeof result === 'string' ? result : JSON.stringify(result, protect)
  }
  async function invoke(name: Name, input: unknown) {
    try {
      const output = await call(name, input)
      return { content: [{ type: 'text', text: output }] }
    } catch {
      if (name === 'run' || name === 'replay') blocked = true
      const message = failureMessage(blocked, name, input)
      return { isError: true, content: [{ type: 'text', text: message }] }
    }
  }
  return { tools, invoke }
}

function failureMessage(blocked: boolean, name: Name, input: unknown) {
  if (blocked) return 'Execution blocked. Inspect evidence before continuing.'
  if (name === 'read' && isRecord(input) && Object.hasOwn(input, 'also'))
    return 'Batch failed. Check access and arguments. Read files over 120 lines or 12000 characters individually.'
  return 'Request failed. Check mission, access and arguments.'
}

function protect(key: string, item: unknown) {
  if (
    /password|passwd|pwd|secret|token|api[-_. ]?key|authorization|cookie|private[-_. ]?key/i.test(
      key,
    )
  )
    return '[REDACTED]'
  return typeof item === 'string' ? redact(item) : item
}
