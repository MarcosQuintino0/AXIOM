#!/usr/bin/env node
import type { ZohoConfig } from './context/zoho.js'
import type { JsonObject } from './core/types.js'
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withRun, read, requireThat, save } from './core/store.js'
import { plan, schedule, account } from './modules/planning.js'
import { dispatch } from './modules/dispatch.js'
import { team, pulse, evidenceSummary } from './modules/team.js'
import { witnesses } from './modules/witnesses.js'
import { followEffects, strategy } from './modules/strategy.js'
import { snapshot, watch } from './modules/dashboard.js'
import { release } from './modules/release.js'
import { remember, recall } from './modules/library.js'
import { experiment, close, policy, verified } from './modules/investigation.js'
import { handoff, review, exportKnowledge } from './modules/review.js'
import { concise } from './core/presentation.js'
import { boundedText, redact, safeRelative, scopedPath } from './context/safety.js'

const base = fileURLToPath(new URL('../', import.meta.url))
const getText = (p: string) => readFileSync(join(base, p), 'utf8')
const body = <T = JsonObject>(file?: string): T =>
  file ? read<T>(resolve(file)) : JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
/** Dispatch a command relative to a QA workspace. Only the process adapter writes stdout. */
export function main(
  root: string,
  args: ['help' | 'actions' | 'skill' | 'orient' | 'read' | 'brief' | '--version', ...string[]],
): Promise<string>
export function main<T = JsonObject>(root: string, args: string[]): Promise<T>
export async function main(root: string, [cmd, arg, n]: string[]): Promise<unknown> {
  if (cmd === 'center') {
    const { center } = await import('./modules/center.js')
    const result = await center(root, body(arg))
    return result.url ?? result
  }
  if (cmd === '--version') return 'V' + read(join(base, 'package.json')).version
  if (cmd === 'skill') return getText('skills/qa-investigar/SKILL.md')
  if (cmd === 'help' || !cmd) return getText('skills/qa-investigar/references/protocolo.md')
  if (cmd === 'actions') {
    const docs = getText('docs/experiments.md')
    if (!arg) return docs
    const sections = docs.split(/^## /m)
    const names = arg.split(',')
    requireThat(
      names.length <= 8 && names.every((name) => /^[a-zA-Z]+$/.test(name)),
      'Selecione até oito ações',
    )
    const fragments = names.map((name) => {
      const row = docs.split('\n').find((line) => line.startsWith('| `' + name + '` |'))
      const heading = (
        {
          assert: 'Asserções',
          database: 'Persistência',
          network: 'Latência',
          session: 'Duas sessões',
          api: 'Dados criados',
        } as Record<string, string>
      )[name]
      const details = heading && sections.find((s) => s.startsWith(heading))
      requireThat(row || details, 'Ação desconhecida')
      return [row, details].filter(Boolean).join('\n')
    })
    return [...new Set(fragments)].join('\n')
  }
  return withRun(root, cmd, async (ctx) => {
    const { mission: m, state: s, dir } = ctx
    const budget = policy(m)
    if (cmd === 'orient')
      return [
        getText('skills/qa-investigar/references/inicio.md'),
        JSON.stringify({ ...m, budget }),
      ].join('\n')
    if (cmd === 'pulse') return pulse(ctx)
    if (cmd === 'digest') return arg ? evidenceSummary(ctx, arg) : witnesses(ctx)
    if (cmd === 'team') {
      const { runExperiment } = await import('./tools/browser.js')
      return team(ctx, body<Parameters<typeof team>[1]>(arg), runExperiment)
    }
    if (cmd === 'explore') {
      const { explore } = await import('./modules/exploration.js')
      return explore(ctx, body(arg))
    }
    if (cmd === 'compare') {
      const { compare } = await import('./modules/compare.js')
      return compare(ctx, arg ? body(arg) : {})
    }
    if (['graph', 'predict', 'diagnose'].includes(cmd)) {
      const { intelligence } = await import('./modules/intelligence.js')
      return intelligence(ctx, cmd, arg ? body(arg) : {})
    }
    if (cmd === 'learn' || cmd === 'evaluate') {
      const { improve } = await import('./modules/improve.js')
      return improve(ctx, cmd, body(arg))
    }
    if (cmd === 'cost') {
      const { cost } = await import('./modules/metrics.js')
      return cost(ctx)
    }
    if (cmd === 'dashboard') return snapshot(ctx)
    if (cmd === 'watch') return watch(root).then(({ url }) => url)
    if (cmd === 'remember') return remember(ctx, body(arg))
    if (cmd === 'recall') return recall(ctx, arg)
    if (cmd === 'usage') return account(ctx, body<Parameters<typeof account>[1]>(arg))
    if (cmd === 'release') return release(ctx, arg ? body(arg) : {})
    if (cmd === 'suite') {
      const { suite } = await import('./modules/suite.js')
      return suite(ctx, arg ? body(arg) : {})
    }
    if (['bug', 'retest', 'automate'].includes(cmd)) {
      const { lifecycle } = await import('./modules/lifecycle.js')
      return lifecycle(ctx, cmd, arg ?? '', n ? body(n) : {})
    }
    if (cmd === 'plan') {
      const result: JsonObject = plan(ctx, body(arg))
      // Show the link conventions before the first plan that can spend the budget.
      // Operation steps and assertion steps belong to different indexes in a request.
      if (!s.runs.length && !result.left.stop && (result.portfolio || result.flows)) {
        result.runLinks = {
          ...(result.portfolio && {
            operations:
              'Em run, use [{"name":"nome do catálogo","steps":[1]}] para a ação ou leitura no passo 1. Não inclua assert, wait ou preparação técnica. Em samples, use operation por linha.',
          }),
          ...(result.flows && {
            probes:
              'Use o número da asserção em step. Para um mesmo risco e efeito, separe control e challenge em execuções distintas. Mude a condição e o preparo sem repetir uma gravação na mesma massa.',
          }),
          checks:
            'Conte os passos desde 1. Em riskChecks indique o passo do assert. Uma asserção pertence a um risco. Para o mesmo passo, o vínculo de probes já basta.',
        }
      }
      if (s.operations?.length && m.sources?.length) {
        const { findLeads } = await import('./modules/leads.js')
        s.leads = await findLeads(ctx)
        if (s.leads.length) result.leads = s.leads.slice(0, 6)
      }
      return result
    }
    if (cmd === 'next') return schedule(ctx)
    if (cmd === 'map' || cmd === 'critic') {
      const { coverageMap, critic } = await import('./modules/coverage.js')
      return cmd === 'map' ? coverageMap(ctx, body(arg)) : critic(ctx)
    }
    if (cmd === 'dispatch') {
      const { runExperiment } = await import('./tools/browser.js')
      return dispatch(ctx, body(arg), runExperiment)
    }
    if (cmd === 'impact') {
      requireThat(!s.closed, 'Relato fechado')
      const { impact } = await import('./context/impact.js')
      const result = await impact(ctx, arg ?? m.prompt)
      save(join(dir, 'impact.json'), result)
      const { changes, risks, gaps, provenance } = result
      s.analysis = {
        changes: changes.map(({ id, source, repository, status, layer }) => ({
          id,
          source,
          repository,
          status,
          layer,
        })),
        risks: risks.map(({ id, title, priority, reason, changes, confidence }) => ({
          id,
          title,
          priority,
          reason,
          changes,
          confidence,
        })),
        gaps,
        provenance: { repositories: provenance.repositories },
      }
      s.contextCalls++
      if (m.output !== 'compact') return result
      const labels = new Map(result.nodes.map((node) => [node.id, node.label]))
      return {
        ...s.analysis,
        risks: s.analysis.risks.slice(0, 16),
        changes: s.analysis.changes.slice(0, 20),
        risksTotal: risks.length,
        changesTotal: changes.length,
        evidence: risks
          .slice(0, 10)
          .map((r) => ({ id: r.id, source: r.evidence?.[0]?.source, line: r.evidence?.[0]?.line })),
        paths: result.impactPaths.slice(0, 6).map((path) => ({
          from: changes.find((c) => c.id === path.change)?.source,
          to: labels.get(path.target),
          confidence: path.confidence,
          depth: path.edges.length,
        })),
      }
    }
    if (cmd === 'mission') return { ...m, budget }
    if (cmd === 'brief')
      return [
        getText('skills/qa-investigar/SKILL.md'),
        JSON.stringify({ ...m, budget }),
        getText('skills/qa-investigar/references/protocolo.md'),
        getText('docs/experiments.md'),
      ].join('\n')
    if (cmd === 'handoff') return handoff(ctx, arg ?? '')
    if (cmd === 'review') return review(ctx, body(arg))
    if (cmd === 'knowledge') return exportKnowledge(ctx, body(arg))
    if (cmd === 'status') return s
    if (cmd === 'read') {
      const file = safeRelative(arg)
      const start = Number(n ?? 1)
      requireThat(
        file && [...(m.documents ?? []), ...(m.sources ?? [])].includes(file),
        'Arquivo fora da missão',
      )
      requireThat(Number.isSafeInteger(start) && start > 0, 'Linha inválida')
      const text = redact(await boundedText(await scopedPath(root, file), 256 * 1024))
      const lines = text.replace(/\r\n?/g, '\n').split('\n')
      s.contextCalls++
      return lines
        .slice(start - 1, start + 119)
        .map((line, i) => start + i + ' ' + line)
        .join('\n')
        .slice(0, 12000)
    }
    if (cmd === 'context') {
      s.contextCalls++
      const { buildContext } = await import('./context/index.js')
      const zoho = process.env.QA_ZOHO_CONFIG
        ? read<ZohoConfig>(process.env.QA_ZOHO_CONFIG)
        : undefined
      return buildContext({
        mission: m,
        root,
        query: arg || m.prompt,
        limit: Math.min(24000, Math.max(500, Number(n) || 7000)),
        cacheDir: join(dir, 'cache'),
        ...(zoho ? { zoho } : {}),
      })
    }
    if (cmd === 'run' || cmd === 'replay') {
      const { runExperiment } = await import('./tools/browser.js')
      const input = cmd === 'run' ? body(arg) : { replay: arg }
      const { critic, coverageMap } = await import('./modules/coverage.js')
      let pending
      if (input?.choice !== undefined) {
        const choice = input.choice
        const review = s.coverage?.reviews.at(-1)
        requireThat(
          !input.replay &&
            review &&
            review.throughRun === s.runs.at(-1)?.id &&
            choice &&
            choice.review === review.id &&
            Array.isArray(input.risks) &&
            input.risks.includes(choice.subject) &&
            Array.isArray(choice.considered) &&
            choice.considered.some((x: JsonObject) => x !== choice.subject),
          'Em choice, use a revisão atual, um risco desta execução e uma alternativa considerada',
        )
        // Validate before spending the budget. Do not award a decision for a rejected plan.
        const draft = { ...ctx, state: { ...s } }
        coverageMap(draft, { decisions: [{ ...choice, action: 'prioritize' }] })
        pending = draft.state.coverage
      }
      const result = await experiment(ctx, input, runExperiment)
      if (pending) {
        pending.decisions.at(-1)!.appliedTo = result.id
        s.coverage = pending
      }
      const output: JsonObject = m.output === 'compact' ? concise(result) : result
      if (result.uncheckedAssertions?.length) {
        const { offline, unverifiedStatusHints, pendingCases } = evidenceSummary(ctx, result.id)
        const signals = [
          ...(offline ?? []).filter((x) => !x.pass),
          ...(unverifiedStatusHints ?? []),
        ]
        if (signals.length) output.unverifiedSteps = signals.map((x) => x.step)
        if (pendingCases) output.pendingCases = pendingCases.slice(0, 5)
      }
      if (s.candidates?.length || s.coverage?.rules?.length) {
        const scheduled = schedule(ctx)
        const { next, left, flows, portfolio } = scheduled
        output.guidance = {
          next: next?.id,
          action: next?.action,
          left,
          strategy: strategy(ctx, scheduled, result),
        }
        if (!left.stop && result.observations?.some((o: JsonObject) => o.action === 'api')) {
          const follow = followEffects(verified(dir, s.runs.at(-1)!, 'plan'), result)
          if (follow) output.guidance.persistence = follow
        }
        const review = critic(ctx, { scheduled, automatic: true })
        const focus = review.next
        output.guidance.review = {
          id: review.id,
          throughRun: review.throughRun,
          next: focus
            ? {
                kind: focus.kind,
                subject: focus.subject,
                action: focus.next,
                signals: focus.signals,
                assertions: focus.assertions,
                discriminator: focus.discriminator,
              }
            : null,
        }
        if (portfolio) {
          const { total, unprobed, probed, verified, next: priorities } = portfolio
          output.guidance.operations = {
            total,
            unprobed,
            probed,
            verified,
            next: priorities.slice(0, 4),
          }
          if (portfolio.interaction && !flows) output.guidance.interaction = portfolio.interaction
          else if (portfolio.challenge && !flows && ['passed', 'failed'].includes(result.status))
            output.guidance.challenge = portfolio.challenge
          if (!left.stop && s.leads?.length) {
            const order = new Map(portfolio.operations.map((op) => [op.name, op.checks]))
            const unused = s.leads.filter(
              (l: JsonObject) =>
                order.has(l.operation) && !(s.offeredLeads ?? []).includes(l.operation),
            )
            const lead = unused.sort(
              (a: JsonObject, b: JsonObject) =>
                (order.get(a.operation) ?? 0) - (order.get(b.operation) ?? 0),
            )[0]
            if (lead) {
              output.guidance.lead = lead
              s.offeredLeads = [...(s.offeredLeads ?? []), lead.operation]
            }
          }
        }
        if (flows) {
          const { total, observed, unresolved, next: probe, journey } = flows
          output.guidance.effects = { total, observed, unresolved, next: probe }
          if (journey && result.status === 'passed') output.guidance.journey = journey
        }
      }
      if (result.remainingRuns <= 1 && s.runs.some((r) => r.status === 'failed')) {
        const { candidates } = witnesses(ctx)
        if (candidates.length)
          output.review = {
            command: 'digest',
            candidates: candidates.slice(0, 4).map(({ run, step, intervening, identical }) => ({
              run,
              step,
              intervening,
              identical,
            })),
          }
      }
      return output
    }
    if (cmd === 'evidence') {
      const run = s.runs.find((r) => r.id === arg)
      requireThat(run, 'ID desconhecido')
      const value = verified(dir, run, n === 'plan' ? 'plan' : 'result')
      if (n && /^\d+$/.test(n))
        return value.observations?.find((o: JsonObject) => o.step === Number(n)) ?? null
      return value
    }
    if (cmd === 'close') {
      const report = close(ctx, body(arg))
      return {
        id: s.id,
        report: join(dir, 'report.html'),
        guides: report.findings.map((f: JsonObject) => join(dir, f.id + '.html')),
        findings: report.findings.length,
        executions: report.executions,
      }
    }
    throw Error('Comando desconhecido. Use help.')
  })
}
export async function cli(root: string, args: string[]) {
  try {
    const result = await main(root, args)
    console.log(typeof result === 'string' ? result : JSON.stringify(result))
  } catch (e) {
    console.error(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }))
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
