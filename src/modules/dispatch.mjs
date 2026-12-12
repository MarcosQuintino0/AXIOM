import { digest, requireThat as check, now } from '../core/store.mjs'
import { remaining, schedule, validatePlan } from './planning.mjs'
import { experiment } from './investigation.mjs'

// Substitute only entire JSON values. All inputs still go through runExperiment.
export function expandMatrix(input) {
  check(!input.plans && Array.isArray(input.cases) && input.cases.length>=1 && input.cases.length<=30,
    'Use uma matriz com 1 a 30 exemplos')
  const template=JSON.stringify(input.template)
  check(typeof template==='string' && template.length<=64000,'Modelo de teste inválido')
  return input.cases.map(values=>{
    check(values&&typeof values==='object'&&!Array.isArray(values),'Exemplo inválido')
    const used=new Set()
    const plan=JSON.parse(template,(_,v)=>{
      if(!v||typeof v!=='object'||!Object.hasOwn(v,'param')||Object.keys(v).length!==1)return v
      check(typeof v.param==='string' && Object.hasOwn(values,v.param),'Parâmetro ausente')
      const value=values[v.param]
      check(value===null || typeof value==='boolean'||Number.isFinite(value)||
        (typeof value==='string'&&value.length<=500),'Utilize parâmetros escalares')
      used.add(v.param)
      return value
    })
    check(used.size>0 && Object.keys(values).every(k=>used.has(k)),'Exemplo sem uso no modelo')
    return plan
  })
}

// Only the host chooses an AI. Dispatch operates on author-supplied experiments,
// re-ranking independent plans after every observation. No shell or model calls.
export async function dispatch(ctx,input,runner) {
  const {state:s}=ctx
  check(!remaining(ctx).stop,'Sessão fechada ou orçamento esgotado')
  const plans=input.template?expandMatrix(input):input.plans
  check(Array.isArray(plans)&&plans.length>0&&plans.length<=30,'Envie de 1 a 30 planos')
  let queue=plans.map((plan,i)=>{
    check(!plan.replay&&Array.isArray(plan.steps)&&plan.steps.length>0&&plan.steps.length<=100,'Plano inválido')
    check(validatePlan(ctx,plan).length===1,'Atribua um risco principal por plano')
    check(['hypothesis','expected','source','alternative'].every(k=>typeof plan[k]==='string'&&plan[k].trim()),'Plano sem justificativa')
    check(['always','divergence'].includes(plan.when??'always'),'Condição inválida')
    check(!plan.when||plan.when==='always'||s.candidates.find(c=>c.id===plan.risks[0]).after.length,'Vincule o risco ao seu antecedente')
    return {plan,index:i+1,hash:digest(JSON.stringify(plan.steps))}
  })
  check(new Set(queue.map(q=>q.hash)).size===queue.length,'Experimentos idênticos no lote')
  const signature=digest(JSON.stringify(plans))
  const batches=s.batches??=[]
  let record=batches.find(b=>b.signature===signature)
  if(input.resume!==undefined){
    check(record&&input.resume===record.id,'O lote ou o conteúdo mudou')
    // A started item may have written to the target before the process died.
    // Preserve it separately for manual reconciliation and never auto-retry it.
    if(record.current){
      const {index,id}=record.current
      const run=s.runs.find(r=>r.id===id)
      record.executed.push({index,id,status:run?.status??'interrupted',risk:plans[index-1].risks[0]})
      delete record.current
    }
    queue=queue.filter(q=>record.skipped.includes(q.index))
    check(queue.length,'Não há itens pendentes')
    delete record.finished
  }else{
    check(!record,'Lote já registrado. Use resume com o ID do lote para executar somente pendências')
    record={id:'B'+(batches.length+1),signature,started:now(),executed:[],skipped:queue.map(q=>q.index)}
    batches.push(record)
  }
  const {executed}=record
  ctx.flush()
  while(queue.length){
    const {left,cases}=schedule(ctx)
    if(left.stop)break
    const rank = item => {
      const risk=cases.find(r=>r.id===item.plan.risks[0])
      if(item.plan.steps.length>left.steps || (item.plan.when==='divergence' && !risk.triggered.length))return -1
      return risk.weight - Math.min(9,risk.runs.length*2)
    }
    queue.sort((a,b)=>rank(b)-rank(a)||a.index-b.index)
    if(rank(queue[0])<0)break
    const {plan,index}=queue.shift()
    const risk=cases.find(c=>c.id===plan.risks[0])
    record.current={index,id:'E'+(s.runs.length+1)}
    record.skipped=queue.map(q=>q.index)
    ctx.flush()
    const result=await experiment(ctx,plan,runner)
    executed.push({index,id:result.id,status:result.status,risk:risk.id,priority:risk.priority,triggered:risk.triggered})
    delete record.current
    ctx.flush()
    if(['error','interrupted'].includes(result.status))break
  }
  record.finished=now()
  return {...record,left:remaining(ctx)}
}
