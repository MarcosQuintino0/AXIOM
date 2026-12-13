import { digest, now, requireThat as check } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { remaining, schedule, account } from './planning.mjs'
import { assertionGaps, experiment, verified } from './investigation.mjs'
import { inspectPending, interruptedChecks } from '../tools/browser.mjs'
import { pendingCases } from './portfolio.mjs'

const specialties = [
  ['concorrência',/concorr|simult|ass[ií]ncron|sess[oã]|fila|race|reenvio/],
  ['persistência',/banco|sql|persist|tabela|schema/],
  ['experiência',/acessib|teclado|leitor|contraste|experi[eê]ncia/],
  ['interface',/tela|front|formul|visual|layout|modal|\.vue|\.tsx/],
  ['serviço',/api|back|contrato|endpoint|servi[çc]o/]
]
const roleOf = c => specialties.find(([,pattern])=>pattern.test((c.area+' '+c.title).toLowerCase()))?.[0]??'negócio'
const normalize = v=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v
const signature = steps=>digest(JSON.stringify(normalize(steps)))
const active = t=>t.status==='assigned' && Date.parse(t.until)>Date.now()
const note = v=>safeLabel(v,440).trim()
const validAgent = v=>typeof v==='string' && /^[a-zA-Z0-9_-]{1,48}$/.test(v)

export function evidenceSummary(ctx,id) {
  const run=ctx.state.runs.find(r=>r.id===id)
  check(run?.resultHash,'Execução incompleta ou ausente')
  const result=verified(ctx.dir,run,'result')
  const plan=verified(ctx.dir,run,'plan')
  const offline=inspectPending(plan,result)
  const pending=pendingCases(plan,result,offline)
  const hints=interruptedChecks(plan,result)
  const assertions=result.observations?.filter(o=>o.action==='assert')??[]
  const err=result.error
  const fields=(result.observations??[]).filter(o=>o.action!=='assert'&&o.value!==undefined)
  return {id,status:run.status,risks:run.risks,hypothesis:note(run.statement),
    ...assertionGaps(plan,result),
    ...(run.riskEvidence?.length ? { riskEvidence:run.riskEvidence } : {}),
    ...(offline.length?{offline}:{ }),
    ...(pending.length?{pendingCases:pending}:{}),
    ...(hints.length?{unverifiedStatusHints:hints}:{}),
    verifiedAssertions:assertions.length,steps:fields.map(o=>[o.step,o.saveAs??o.action]),
    failure:err?{step:err.step,action:err.action,operator:err.operator,message:note(err.message),
      actual:note(JSON.stringify(err.actual)),expected:note(JSON.stringify(err.expected))}:note(result.message)||undefined,
    durationMs:result.durationMs,read:'evidence '+id+' N'}
}
function assignments(ctx) {
  const {state:s,mission:m}=ctx
  const {left,cases}=schedule(ctx)
  const taken=(s.jobs??[]).filter(active)
  const waiting=cases.filter(c=>!['checked','repeated'].includes(c.status)&&c.linkedRuns.length<3&&!taken.some(t=>t.risk===c.id))
    .sort((a,b)=>b.weight-a.weight||a.linkedRuns.length-b.linkedRuns.length)
  const slots=Math.max(0,Math.min((m.budget?.maxAgents??1)-taken.length,left.runs-taken.length,
    Math.max(1,Math.floor(left.steps/4))-taken.length,left.tokens??Infinity))
  const choices=[]
  for(const c of waiting) {
    if(choices.length>=slots||left.stop)break
    const role=roleOf(c)
    if([...taken,...choices].some(w=>w.role===role))continue
    const complex=c.triggered.length>0||c.status==='divergence'||(c.priority==='high'&&role==='concorrência')
    const profile=complex?'deep':'standard'
    choices.push({risk:c.id,role,priority:c.priority,reason:c.reason,action:c.action,
      model:safeLabel(m.models?.[profile],80)||'gpt-6.2-sol',effort:complex?'xhigh':'high',
      triggered:c.triggered,title:c.title,source:c.source})
  }
  const room=left.steps-taken.reduce((n,t)=>n+t.steps,0)
  const tokenRoom=left.tokens===null?null:left.tokens-taken.reduce((n,t)=>n+(t.tokens??0),0)
  const granted=choices.slice(0,Math.max(0,Math.min(room,tokenRoom??Infinity)))
  const share=(n,i)=>Math.floor(n/granted.length)+(i<n%granted.length?1:0)
  return {left,active:taken.map(({id,risk,agent,role,until})=>({id,risk,agent,role,until})),
    available:granted.map((job,i)=>({...job,steps:Math.min(100,share(room,i)),tokens:tokenRoom===null?null:share(tokenRoom,i)})),
    pending:waiting.length,
    stopReason:left.stop?'sessão encerrada ou limite atingido':taken.length&&!granted.length?'aguardar especialistas':
      !waiting.length?'fila esgotada, revisar evidências e lacunas':!granted.length?'saldo reservado':null}
}

export function pulse(ctx) {
  const {state:s}=ctx
  const board=assignments(ctx)
  return {...board,shared:(s.jobs??[]).filter(t=>t.note).slice(-8).map(({id,risk,agent,note,run})=>({id,risk,agent,note,run})),
    recent:s.runs.slice(-5).map(r=>({id:r.id,status:r.status,risks:r.risks,riskEvidence:r.riskEvidence??[]}))}
}

export async function team(ctx,input,runner) {
  const {state:s}=ctx
  const {action,agent}=input
  check(!s.closed&&validAgent(agent),'Sessão encerrada ou agente inválido')
  const jobs=s.jobs??=[]
  if(action==='claim'){
    for(const job of jobs)if(job.status==='assigned'&&!active(job))job.status='expired'
    check(!jobs.some(t=>active(t)&&t.agent===agent),'Agente já tem uma atribuição')
    check(jobs.length<500,'Limite de atribuições')
    const board=pulse(ctx)
    const choice=board.available.find(t=>!input.risk||input.risk===t.risk)
    check(choice,'Sem atribuição disponível para o risco')
    const task={...choice,id:'T'+(jobs.length+1),agent,status:'assigned',at:now(),
      until:new Date(Date.now()+Math.min(board.left.seconds,300)*1000).toISOString()}
    jobs.push(task)
    return {...task,shared:board.shared,prior:board.recent,
      limits:'Frontend e backend somente leitura. Use apenas a área de QA. Sem commit ou push sem autorização explícita do usuário para cada operação. Repassar estes limites ao delegar.'}
  }
  const task=jobs.find(t=>t.id===input.id)
  check(task&&task.agent===agent&&active(task),'Atribuição inválida ou expirada')
  const reason=note(input.note)
  check(reason,'Informe o motivo da decisão')
  if(action==='release'){
    Object.assign(task,{status:'released',note:reason,finished:now()})
    return pulse(ctx)
  }
  check(action==='execute','Ação desconhecida')
  const plan=input.plan
  check(Array.isArray(plan?.steps)&&plan.steps.length>0&&plan.steps.length<=task.steps&&!plan.replay,'Plano fora da cota')
  check(['hypothesis','expected','source','alternative'].every(k=>note(plan[k])),'Justifique o experimento')
  const key=signature(plan.steps)
  const existing=s.runs.find(r=>r.planHash && signature(verified(ctx.dir,r,'plan').steps)===key)
  if(existing){
    Object.assign(task,{status:'duplicate',note:reason,run:existing.id,finished:now()})
    return {status:'duplicate',id:existing.id,action:'Consulte digest ou solicite replay explícito'}
  }
  check(!remaining(ctx).stop && plan.steps.length<=remaining(ctx).steps,'Sem orçamento para esta execução')
  Object.assign(task,{status:'started',run:'E'+(s.runs.length+1),note:reason})
  ctx.flush()
  const result=await experiment(ctx,{...plan,risks:[task.risk]},runner)
  Object.assign(task,{status:result.status,finished:now()})
  ctx.flush()
  return evidenceSummary(ctx,result.id)
}

// Hosts supply a model adapter. Agents see only the selected contract and compact notes.
// Plan generation is parallel; state mutation and application writes remain serialized.
export async function orchestrate(ctx,{propose,runner,rounds=3}) {
  check(typeof propose==='function'&&typeof runner==='function'&&Number.isInteger(rounds)&&rounds>0&&rounds<=30,'Configuração de equipe inválida')
  const events=[]
  for(let round=0;round<rounds;round++){
    const board=pulse(ctx)
    if(!board.available.length)break
    const tasks=[]
    for(const item of board.available){
      const agent='worker-'+((ctx.state.jobs?.length??0)+1)
      tasks.push(await team(ctx,{action:'claim',agent,risk:item.risk}))
    }
    ctx.flush()
    const answers=await Promise.allSettled(tasks.map(task=>Promise.resolve().then(()=>propose(structuredClone(task)))))
    // All model calls have already happened. Debit the entire round before
    // permitting the first action so a slower reply cannot bypass the limit.
    for(const [i,result] of answers.entries()){
      if(result.status!=='fulfilled'||!result.value?.usage)continue
      try { account(ctx,{...result.value.usage,agent:tasks[i].agent}) }
      catch { answers[i]={status:'rejected'} }
    }
    ctx.flush()
    for(const [i,result] of answers.entries()){
      const task=tasks[i]
      try{
        check(result.status==='fulfilled','Especialista indisponível')
        const {usage,plan,note}=result.value
        if(task.tokens!==null)check(usage&&usage.input+usage.output<=task.tokens,'Telemetria ausente ou cota de tokens excedida')
        const out=await team(ctx,{agent:task.agent,id:task.id,action:'execute',plan,note},runner)
        events.push(out)
      }catch(error){
        if(task.status==='assigned')Object.assign(task,{status:'blocked',note:note(error.message),finished:now()})
        events.push({id:task.id,status:'blocked',reason:note(error.message)})
      }
      ctx.flush()
    }
    if(!events.slice(-tasks.length).some(e=>['passed','failed'].includes(e.status)))break
  }
  return {events,board:pulse(ctx)}
}
