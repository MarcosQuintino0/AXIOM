#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withRun, read, requireThat } from './core/store.mjs'
import { experiment, close, policy, verified } from './modules/investigation.mjs'
import { html } from './modules/report.mjs'
import { handoff, review, exportKnowledge } from './modules/review.mjs'
import { concise } from './core/presentation.mjs'
import { boundedText, redact, safeRelative, scopedPath } from './context/safety.mjs'

const base = fileURLToPath(new URL('../', import.meta.url))
const getText = (p) => readFileSync(join(base, p), 'utf8')
const body = (file) =>
  file ? read(resolve(file)) : JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
export async function main(root, [cmd, arg, n]) {
  if (cmd === 'skill') return getText('skills/qa-investigar/SKILL.md')
  if (cmd === 'help' || !cmd) return getText('skills/qa-investigar/references/protocolo.md')
  if (cmd === 'actions') return getText('docs/experiments.md')
  return withRun(root, cmd, async (ctx) => {
    const { mission: m, state: s, dir } = ctx
    const budget = policy(m)
    if (cmd === 'mission') return { ...m, budget }
    if (cmd === 'brief')
      return [
        getText('skills/qa-investigar/SKILL.md'),
        JSON.stringify({ ...m, budget }),
        getText('skills/qa-investigar/references/protocolo.md'),
        getText('docs/experiments.md'),
      ].join('\n')
    if (cmd === 'handoff') return handoff(ctx, arg)
    if (cmd === 'review') return review(ctx, body(arg))
    if (cmd === 'knowledge') return exportKnowledge(ctx, body(arg))
    if (cmd === 'status') return s
    if (cmd === 'read') {
      const file = safeRelative(arg)
      const start = Number(n ?? 1)
      requireThat(file && [...(m.documents ?? []), ...(m.sources ?? [])].includes(file), 'Arquivo fora da missão')
      requireThat(Number.isSafeInteger(start) && start > 0, 'Linha inválida')
      const text = redact(await boundedText(await scopedPath(root, file), 256 * 1024))
      const lines = text.replace(/\r\n?/g,'\n').split('\n')
      s.contextCalls++
      return lines.slice(start - 1, start + 119).map((line,i) => (start+i)+' '+line).join('\n').slice(0,12000)
    }
    if (cmd === 'context') {
      s.contextCalls++
      const { buildContext } = await import('./context/index.mjs')
      const zoho = process.env.QA_ZOHO_CONFIG ? read(process.env.QA_ZOHO_CONFIG) : undefined
      return buildContext({
        mission: m,
        root,
        query: arg || m.prompt,
        limit: Math.min(24000, Math.max(500, Number(n) || 7000)),
        cacheDir: join(dir, 'cache'),
        zoho,
      })
    }
    if (cmd === 'run' || cmd === 'replay') {
      const { runExperiment } = await import('./tools/browser.mjs')
      const result = await experiment(ctx, cmd === 'run' ? body(arg) : { replay: arg }, runExperiment)
      return m.output === 'compact' ? concise(result) : result
    }
    if (cmd === 'evidence') {
      const run = s.runs.find((r) => r.id === arg)
      requireThat(run, 'ID desconhecido')
      const value = verified(dir, run, n === 'plan' ? 'plan' : 'result')
      if (n && /^\d+$/.test(n)) return value.observations?.find((o) => o.step === Number(n)) ?? null
      return value
    }
    if (cmd === 'close') {
      const report = close(ctx, body(arg))
      writeFileSync(join(dir, 'report.html'), html(report))
      return {
        id: s.id,
        report: join(dir, 'report.html'),
        findings: report.findings.length,
        executions: report.executions,
      }
    }
    throw Error('Comando desconhecido. Use help.')
  })
}
export async function cli(root, args) {
  try {
    const result = await main(root, args)
    console.log(typeof result === 'string' ? result : JSON.stringify(result))
  } catch (e) {
    console.error(JSON.stringify({ error: e.message }))
    process.exitCode = 1
  }
}
if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2)
  const root = argv[0] === '--root' ? resolve(argv.splice(0, 2)[1]) : process.cwd()
  await cli(root, argv)
}
