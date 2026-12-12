import { requireThat as check, now } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { policy } from '../core/policy.mjs'

const score = { high: 3, medium: 2, low: 1 }
const clean = v => safeLabel(v, 400).trim()
const key = s => s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()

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
  const add=({title,reason,priority='medium',area='geral',source,after=[],origin})=>{
    const name=clean(title), rationale=clean(reason), group=clean(area)
    check(name&&rationale&&group&&Object.hasOwn(score,priority),'Informe título, área, motivo e prioridade válida')
    check(Array.isArray(after)&&after.every(id=>existing.some(c=>c.id===id)),'Risco relacionado desconhecido')
    if(existing.some(c=>key(c.title)===key(name)&&key(c.area)===key(group)))return
    check(existing.length<100,'Limite de 100 riscos')
    existing.push({id:'R'+(existing.length+1),title:name,reason:rationale,priority,area:group,
      source:clean(source),after:[...new Set(after)],origin,at:now()})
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
  if(omitted)s.omitted=omitted
  s.candidates=existing
  return schedule(ctx)
}

export function schedule(ctx) {
  const {state:s,mission:m}=ctx
  const left=remaining(ctx)
  const cases=(s.candidates??[]).map(c=>{
    const attempts=s.runs.filter(r=>r.risks?.includes(c.id))
    const observed=attempts.filter(r=>['failed','passed'].includes(r.status))
    const failed=observed.filter(r=>r.status==='failed'&&r.failureKey)
    let status='open'
    if (failed.length) status=failed.length>1 && new Set(failed.map(r=>r.failureKey)).size===1?'repeated':'divergence'
    else if(observed.some(r=>r.checked))status='checked'
    else if(attempts.length)status=observed.length?'observed':'blocked'
    const triggered=c.after.filter(id=>s.runs.some(r=>r.failureKey&&r.risks?.includes(id)))
    const weight=score[c.priority]*10+(triggered.length?20:0)
    const action={
      open:'Variar uma condição e conferir uma regra independente',
      observed:'Adicionar uma asserção verificável',
      blocked:'Corrigir a preparação ou procurar outra via autorizada',
      divergence:'Isolar a divergência e refutar a alternativa',
      repeated:'Encaminhar as evidências para revisão',
      checked:'Registrar os limites da amostra',
    }[status]
    return {...c,status,action,triggered,weight,runs:attempts.map(r=>r.id)}
  })
  const pending=cases.filter(c=>!['checked','repeated'].includes(c.status)&&c.runs.length<3)
    .sort((a,b)=>b.weight-a.weight||a.runs.length-b.runs.length)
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
  return {left,next,lanes,cases,omitted:s.omitted,unassigned:s.runs.filter(r=>!r.risks?.length).map(r=>r.id)}
}

export function validatePlan(ctx,plan) {
  const {state:s}=ctx
  check(!remaining(ctx).stop,'Sessão fechada ou orçamento esgotado')
  const risks=plan.risks??[]
  check(Array.isArray(risks)&&risks.every(id=>s.candidates?.some(c=>c.id===id)),'Risco desconhecido')
  if(risks.length)check(plan.hypothesis?.trim(),'Informe hipótese para verificar risco')
  return [...new Set(risks)]
}
