#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withRun, read, requireThat, save } from './core/store.mjs'
import { plan, schedule, account } from './modules/planning.mjs'
import { dispatch } from './modules/dispatch.mjs'
import { team, pulse, evidenceSummary } from './modules/team.mjs'
import { snapshot, watch } from './modules/dashboard.mjs'
import { release } from './modules/release.mjs'
import { remember, recall } from './modules/library.mjs'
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
  if(cmd==='center'){
    const {center}=await import('./modules/center.mjs')
    const result=await center(root,body(arg))
    return result.url??result
  }
  if (cmd === '--version') return 'V'+read(join(base,'package.json')).version
  if (cmd === 'skill') return getText('skills/qa-investigar/SKILL.md')
  if (cmd === 'help' || !cmd) return getText('skills/qa-investigar/references/protocolo.md')
  if (cmd === 'actions') {
    const docs=getText('docs/experiments.md')
    if(!arg)return docs
    const sections=docs.split(/^## /m)
    const names=arg.split(',')
    requireThat(names.length<=8&&names.every(name=>/^[a-zA-Z]+$/.test(name)),'Selecione até oito ações')
    const fragments=names.map(name=>{
      const row=docs.split('\n').find(line=>line.startsWith('| `'+name+'` |'))
      const heading=({assert:'Asserções',database:'Persistência',network:'Latência',session:'Duas sessões',api:'Dados criados'})[name]
      const details=heading&&sections.find(s=>s.startsWith(heading))
      requireThat(row||details,'Ação desconhecida')
      return [row,details].filter(Boolean).join('\n')
    })
    return [...new Set(fragments)].join('\n')
  }
  return withRun(root, cmd, async (ctx) => {
    const { mission: m, state: s, dir } = ctx
    const budget = policy(m)
    if (cmd === 'orient') return [
      getText('skills/qa-investigar/references/inicio.md'),JSON.stringify({...m,budget})].join('\n')
    if (cmd === 'pulse') return pulse(ctx)
    if (cmd === 'digest') return evidenceSummary(ctx,arg)
    if (cmd === 'team') {
      const {runExperiment}=await import('./tools/browser.mjs')
      return team(ctx,body(arg),runExperiment)
    }
    if (cmd === 'explore') {
      const {explore}=await import('./modules/exploration.mjs')
      return explore(ctx,body(arg))
    }
    if (cmd === 'compare') {
      const {compare}=await import('./modules/compare.mjs')
      return compare(ctx,arg?body(arg):{})
    }
    if (['graph','predict','diagnose'].includes(cmd)) {
      const {intelligence}=await import('./modules/intelligence.mjs')
      return intelligence(ctx,cmd,arg?body(arg):{})
    }
    if (cmd === 'learn' || cmd === 'evaluate') {
      const {improve}=await import('./modules/improve.mjs')
      return improve(ctx,cmd,body(arg))
    }
    if (cmd === 'cost') {
      const {cost}=await import('./modules/metrics.mjs')
      return cost(ctx)
    }
    if (cmd === 'dashboard') return snapshot(ctx)
    if (cmd === 'watch') return watch(root).then(({url})=>url)
    if (cmd === 'remember') return remember(ctx,body(arg))
    if (cmd === 'recall') return recall(ctx,arg)
    if (cmd === 'usage') return account(ctx,body(arg))
    if (cmd === 'release') return release(ctx,arg?body(arg):{})
    if (cmd === 'suite') {
      const {suite}=await import('./modules/suite.mjs')
      return suite(ctx,arg?body(arg):{})
    }
    if (['bug','retest','automate'].includes(cmd)) {
      const {lifecycle}=await import('./modules/lifecycle.mjs')
      return lifecycle(ctx,cmd,arg,n?body(n):{})
    }
    if (cmd === 'plan') return plan(ctx,body(arg))
    if (cmd === 'next') return schedule(ctx)
    if (cmd === 'map' || cmd === 'critic') {
      const { coverageMap, critic } = await import('./modules/coverage.mjs')
      return cmd === 'map' ? coverageMap(ctx, body(arg)) : critic(ctx)
    }
    if (cmd === 'dispatch') {
      const {runExperiment}=await import('./tools/browser.mjs')
      return dispatch(ctx,body(arg),runExperiment)
    }
    if (cmd === 'impact') {
      requireThat(!s.closed,'Relato fechado')
      const {impact}=await import('./context/impact.mjs')
      const result=await impact(ctx,arg??m.prompt)
      save(join(dir,'impact.json'),result)
      const {changes,risks,gaps,provenance}=result
      s.analysis={changes:changes.map(({id,source,repository,status,layer})=>({id,source,repository,status,layer})),
        risks:risks.map(({id,title,priority,reason,changes,confidence})=>({id,title,priority,reason,changes,confidence})),
        gaps,provenance:{repositories:provenance.repositories}}
      s.contextCalls++
      if(m.output!=='compact')return result
      const labels=new Map(result.nodes.map(node=>[node.id,node.label]))
      return {...s.analysis,risks:s.analysis.risks.slice(0,16),changes:s.analysis.changes.slice(0,20),
        risksTotal:risks.length,changesTotal:changes.length,
        evidence:risks.slice(0,10).map(r=>({id:r.id,source:r.evidence?.[0]?.source,line:r.evidence?.[0]?.line})),
        paths:result.impactPaths.slice(0,6).map(path=>({
          from:changes.find(c=>c.id===path.change)?.source,to:labels.get(path.target),
          confidence:path.confidence,depth:path.edges.length
        }))}
    }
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
      const output=m.output === 'compact' ? concise(result) : result
      if(s.candidates?.length){
        const {next,left}=schedule(ctx)
        output.guidance={next:next?.id,action:next?.action,left}
      }
      return output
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
