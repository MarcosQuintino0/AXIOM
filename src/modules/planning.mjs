import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { digest, requireThat as check, now } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { policy } from '../core/policy.mjs'
import { applyProbeResults, flowReview, journey, normalizeFlow } from './flows.mjs'
import { declareOperations, portfolio } from './portfolio.mjs'

const score = { high: 3, medium: 2, low: 1 }
const clean = v => safeLabel(v, 400).trim()
const key = s => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()

const hasText = value => typeof value === 'string' && !!value.trim()

function referenceSource(plan, index, value) {
  if (!value || !hasText(value.ref) ||
    !Object.keys(value).every(field => ['ref', 'path', 'column', 'aggregate'].includes(field)) ||
    (Object.hasOwn(value, 'path') && (!Array.isArray(value.path) ||
      !value.path.every(part => typeof part === 'string' || Number.isInteger(part))))) return undefined
  const source = plan.steps.slice(0, index - 1).findLast(step => step?.saveAs === value.ref)
  return source?.action === 'assert' ? undefined : source
}

function hasDOMValue(actual) {
  return Boolean(actual?.target && Object.keys(actual).every(field => ['target', 'property'].includes(field)))
}

export function checksProduct(plan, index) {
  const step = plan.steps[index - 1]
  if (step?.action !== 'assert' || !hasText(step.operator) || !Object.hasOwn(step, 'actual') ||
    !Object.hasOwn(step, 'expected')) return false
  return Boolean(hasDOMValue(step.actual) || referenceSource(plan, index, step.actual) ||
    referenceSource(plan, index, step.expected))
}

export function checksBehavior(plan, index) {
  if (!checksProduct(plan, index)) return false
  const { actual, expected, operator } = plan.steps[index - 1]
  if (isDeepStrictEqual(actual, expected)) return false
  if (hasDOMValue(actual)) return true
  for (const [operand, other] of [[actual, expected], [expected, actual]]) {
    const source = referenceSource(plan, index, operand)
    if (!source) continue
    const statusOnly = ['api', 'networkWait'].includes(source.action) && operand.path?.length === 1 && operand.path[0] === 'status'
    // A specific client refusal can itself be the rule under test.
    if (!statusOnly || (operator === 'equals' && Number.isInteger(other) && other >= 400 && other < 500)) return true
  }
  return false
}

export function verified(dir, run, type) {
  const bytes = readFileSync(join(dir, run.id, type + '.json'))
  check(digest(bytes) === run[type + 'Hash'], 'Evidência alterada: ' + run.id)
  return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
}

export function validateRiskChecks(plan, risks, probes) {
  if (plan.riskChecks === undefined) return undefined
  check(Array.isArray(plan.riskChecks) && plan.riskChecks.length <= plan.steps.length, 'Vínculos em riskChecks inválidos')
  const checkedSteps = new Set()
  const probedRisks = new Map((probes ?? []).map(probe => [probe.step, probe.risk]))
  return plan.riskChecks.map(link => {
    check(link && risks.includes(link.risk), 'Vincule riskChecks a um risco de run.risks')
    const { risk, step } = link
    check(Number.isSafeInteger(step) && step > 0 && step <= plan.steps.length && checksBehavior(plan, step),
      'Vincule riskChecks ao passo de uma asserção funcional do produto')
    check(!checkedSteps.has(step) && (!probedRisks.has(step) || probedRisks.get(step) === risk),
      'Vincule cada passo de riskChecks a um único risco, em acordo com probes')
    checkedSteps.add(step)
    return { risk, step }
  })
}

function explicitRiskLinks(run) {
  return [...(run.riskChecks ?? []), ...(run.probes ?? [])]
}

export function collectRiskEvidence(plan, result, run) {
  if (run.incompleteNetwork || result.unsettledNetwork?.length || !['passed', 'failed'].includes(result.status)) return []
  const links = explicitRiskLinks(run)
  const declared = new Map(links.map(({ step, risk }) => [step, risk]))
  const soleRisk = !links.length && !run.riskChecks && run.risks?.length === 1 ? run.risks[0] : undefined
  const errorStep = result.status === 'failed' ? result.error?.step : undefined
  const outcomes = new Map((result.observations ?? []).filter(observation => observation.action === 'assert' &&
    (errorStep === undefined || observation.step < errorStep)).map(observation => [observation.step, 'passed']))
  if (run.failureKey && result.status === 'failed' && result.error?.action === 'assert') outcomes.set(errorStep, 'failed')
  return [...outcomes].flatMap(([step, outcome]) => {
    const risk = declared.get(step) ?? soleRisk
    if (!risk || !checksBehavior(plan, step)) return []
    return [{ risk, step, outcome, ...(outcome === 'failed' ? { failureKey: run.failureKey } : {}) }]
  })
}

function reviewRiskRuns({ state, dir }) {
  return state.runs.map(run => {
    if (run.riskEvidence || !dir || !run.planHash || !run.resultHash || !run.risks?.length ||
      (run.risks.length > 1 && !explicitRiskLinks(run).length)) return run
    // Lift risk evidence for older sessions from the sealed artifacts without rewriting them.
    const plan = verified(dir, run, 'plan')
    const result = verified(dir, run, 'result')
    const riskEvidence = collectRiskEvidence(plan, result, run)
    const probes = run.probes?.map(probe => ({ ...probe }))
    applyProbeResults(probes, result, riskEvidence)
    return { ...run, probes, riskEvidence }
  })
}

// One session owns a shared ledger. A host can allocate work to different
// investigators without creating a fresh quota for every investigator.
export function account({state:s}, sample) {
  const { agent, input, cached = 0, output } = sample
  check(/^[a-z0-9_-]{1,48}$/i.test(agent) && typeof agent==='string','Agente inválido')
  check([input,cached,output].every(n=>Number.isSafeInteger(n)&&n>=0) && cached<=input,'Uso inválido')
  const prev=s.usage?.find(u=>u.agent===agent)
  check(!prev || (input>=prev.input && output>=prev.output && cached>=prev.cached && input-cached>=prev.input-prev.cached),'Amostra anterior ao acumulado')
  const usage={agent,input,cached,output,at:now()}
  s.usage=[...(s.usage??[]).filter(u=>u.agent!==agent),usage]
  return usage
}
export function allRuns(s) {
  return [...s.runs,...(s.comparisons??[]).flatMap(c=>c.runs??[])]
}
export function remaining(ctx) {
  const {mission:m,state:s}=ctx, p=policy(m), usage=s.usage??[]
  const total=usage.reduce((v,u)=>v+u.input+u.output,0)
  const cached=usage.reduce((v,u)=>v+u.cached,0)
  const max=m.budget?.maxTokens
  if(max!==undefined)check(Number.isSafeInteger(max)&&max>0,'Limite de tokens inválido')
  const runs=allRuns(s)
  const result={
    runs:p.maxRuns-runs.length,steps:p.maxSteps-runs.reduce((n,r)=>n+r.steps,0),
    seconds:Math.max(0,Math.ceil((Date.parse(s.opened)+60000*p.maxMinutes-Date.now())/1000)),
    tokens:max===undefined?null:Math.max(0,max-total),
    usage:usage.length?{total,cached,uncachedAndOutput:total-cached}:null,
  }
  result.stop=Boolean(s.closed || result.runs<=0 || result.steps<=0 || !result.seconds || result.tokens===0)
  return result
}

export function plan(ctx,input) {
  const {state:s,mission:m}=ctx
  check(!s.closed,'Sessão encerrada')
  const existing=[...(s.candidates??[])]
  const add=({title,reason,priority='medium',area='geral',source,after=[],origin,flow})=>{
    const name=clean(title), rationale=clean(reason), group=clean(area)
    check(name&&rationale&&group&&Object.hasOwn(score,priority),'Informe título, área, motivo e prioridade válida')
    check(Array.isArray(after)&&after.every(id=>existing.some(c=>c.id===id)),'Risco relacionado desconhecido')
    const edge=normalizeFlow(flow)
    const matching=existing.findIndex(c=>key(c.title)===key(name)&&key(c.area)===key(group))
    if(matching!==-1){
      const current=existing[matching]
      if(edge){
        check(!current.flow || JSON.stringify(current.flow)===JSON.stringify(edge),'Fluxo já registrado para esse risco')
        existing[matching]={...current,flow:edge}
      }
      return
    }
    check(existing.length<100,'Limite de 100 riscos')
    existing.push({id:'R'+(existing.length+1),title:name,reason:rationale,priority,area:group,
      source:clean(source),after:[...new Set(after)],origin,at:now(),...(edge?{flow:edge}:{})})
  }
  let omitted
  if(input.auto!==false && !existing.length){
    omitted={criteria:Math.max(0,(m.ticket?.acceptanceCriteria?.length??0)-12),impact:Math.max(0,(s.analysis?.risks?.length??0)-16)}
    for (const [i,title] of (m.ticket?.acceptanceCriteria??[]).slice(0,12).entries())
      add({title,priority:'high',source:'critério '+(i+1),area:'aceite',reason:'Critério de aceite declarado',origin:'ticket'})
    for (const risk of (s.analysis?.risks??[]).slice(0,16))
      add({title:risk.title,reason:risk.reason,priority:risk.priority,source:risk.id,
        area:s.analysis.changes.find(c=>risk.changes.includes(c.id))?.source??'impacto',origin:'impact'})
  }
  check(Array.isArray(input.risks??[]),'risks deve ser uma lista')
  for (const risk of input.risks??[])add({...risk,origin:'investigator'})
  check(existing.length,'Registre ao menos um risco justificado')
  declareOperations(ctx,input.operations)
  if(omitted)s.omitted=omitted
  s.candidates=existing
  return schedule(ctx)
}

export function schedule(ctx) {
  const {state:s,mission:m}=ctx
  const left=remaining(ctx)
  const runs=reviewRiskRuns(ctx)
  const linkedRisks=new Map(runs.map(run=>{
    const links=explicitRiskLinks(run)
    return [run.id,new Set(links.length || run.riskChecks ? links.map(link=>link.risk) :
      run.risks?.length===1 ? run.risks : [])]
  }))
  const diverged=new Set(runs.flatMap(run=>(run.riskEvidence??[]).filter(item=>item.outcome==='failed').map(item=>item.risk)))
  const cases=(s.candidates??[]).map(c=>{
    const attempts=runs.filter(r=>r.risks?.includes(c.id))
    const linkedRuns=attempts.filter(r=>linkedRisks.get(r.id).has(c.id)).map(r=>r.id)
    const observed=attempts.filter(r=>['failed','passed'].includes(r.status))
    const evidence=attempts.flatMap(r=>(r.riskEvidence??[]).filter(item=>item.risk===c.id).map(({risk,...item})=>({run:r.id,...item})))
    const failed=evidence.filter(item=>item.outcome==='failed')
    let status='open'
    if (failed.length) status=failed.length>1 && new Set(failed.map(item=>item.failureKey)).size===1?'repeated':'divergence'
    else if(evidence.length)status='checked'
    else if(attempts.length)status=observed.length?'observed':'blocked'
    const triggered=c.after.filter(id=>diverged.has(id))
    const weight=score[c.priority]*10+(triggered.length?20:0)
    const action={
      open:'Variar uma condição e conferir uma regra independente',
      observed:'Adicionar uma asserção verificável',
      blocked:'Corrigir a preparação ou procurar outra via autorizada',
      divergence:'Isolar a divergência e refutar a alternativa',
      repeated:'Encaminhar as evidências para revisão',
      checked:'Registrar os limites da amostra',
    }[status]
    return {...c,status,action,triggered,weight,runs:attempts.map(r=>r.id),linkedRuns,evidence}
  })
  const pending=cases.filter(c=>!['checked','repeated'].includes(c.status)&&c.linkedRuns.length<3)
    .sort((a,b)=>b.weight-a.weight||a.linkedRuns.length-b.linkedRuns.length)
  const groups=[...new Set(pending.filter(c=>c.priority==='high'||c.triggered.length).map(c=>c.area))]
  if(!groups.length && pending.length) groups.push(pending[0].area)
  const limit=m.budget?.maxAgents??1
  check(Number.isSafeInteger(limit)&&limit>0&&limit<=16,'Limite de agentes inválido')
  const n=left.stop?0:Math.min(limit,groups.length,Math.max(1,Math.floor(left.runs/3)),Math.max(1,Math.floor(left.steps/12)))
  const lanes=Array.from({length:n},(_,i)=>{
    const quota=v=>Math.floor(v/n)+(i<v%n?1:0)
    return {role:i?'specialist-'+i:'lead',areas:[],risks:[],runs:quota(left.runs),steps:quota(left.steps),
      tokens:left.tokens==null?null:quota(left.tokens)}
  })
  if(n)for(const c of pending){
    const index=groups.indexOf(c.area)
    const lane=lanes[index<0?0:index%n]
    lane.risks.push(c.id)
    if(!lane.areas.includes(c.area))lane.areas.push(c.area)
  }
  const next=left.stop?null:pending[0]??null
  const flows=flowReview({...s,runs},left.stop,diverged,ctx.dir ? run => verified(ctx.dir, run, 'plan') : undefined)
  if (flows && !left.stop && left.runs>=2 && left.steps>=6 && m.mode!=='ticket') {
    const route=journey(flows)
    if (route) flows.journey=route
  }
  const coverage=portfolio(ctx,left)
  return {left,next,lanes,cases,omitted:s.omitted,unassigned:s.runs.filter(r=>!r.risks?.length).map(r=>r.id),
    ...(coverage?{portfolio:coverage}:{}),
    ...(flows?{flows}:{})}
}

export function validatePlan(ctx,plan) {
  const {state:s}=ctx
  check(!remaining(ctx).stop,'Sessão fechada ou orçamento esgotado')
  const risks=plan.risks??[]
  check(Array.isArray(risks)&&risks.every(id=>s.candidates?.some(c=>c.id===id)),'Risco desconhecido')
  if(risks.length)check(plan.hypothesis?.trim(),'Informe hipótese para verificar risco')
  return [...new Set(risks)]
}
