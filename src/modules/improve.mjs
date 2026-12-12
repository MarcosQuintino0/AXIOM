import { existsSync,readFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, now, read, save, requireThat as check } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { sealed } from './review.mjs'

const remedies={
  context:'Vincular a hipótese a uma regra verificável, registrando contradições e versão.',
  missing:'Gerar uma relação independente entre operações e variar uma condição por vez.',
  priority:'Reservar uma execução para cada domínio crítico antes de repetir fluxos.',
  assertion:'Validar a origem da observação e executar um controle que refute o oráculo.',
  execution:'Verificar estado inicial, seletor único e término da operação antes da comparação.',
  review:'Solicitar reprodução independente e separar fatos observados de inferências.',
  budget:'Repartir a cota pela criticidade e substituir saídas extensas por excertos sob demanda.'
}
const label=x=>safeLabel(x,600).trim()
const key=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)
const validList=x=>Array.isArray(x)&&x.every(key)&&new Set(x).size===x.length

function score(arm,truth){
  check(arm?.blind===true&&key(arm.session)&&validList(arm.detected)&&arm.detected.every(id=>truth.includes(id)),
    'Avaliação exige sessão cega e defeitos adjudicados do conjunto')
  for(const k of ['falsePositives','tokens','durationMs','errors'])check(Number.isSafeInteger(arm[k])&&arm[k]>=(['tokens','durationMs'].includes(k)?1:0),'Medição inválida')
  return {tp:arm.detected.length,fp:arm.falsePositives,fn:truth.length-arm.detected.length,
    errors:arm.errors,tokens:arm.tokens,ms:arm.durationMs}
}
function combine(rows){
  const sum=k=>rows.reduce((n,r)=>n+r[k],0)
  const tp=sum('tp'),fp=sum('fp'),fn=sum('fn'),tokens=sum('tokens')
  return {tp,fp,fn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,
    errors:sum('errors'),tokens,ms:sum('ms'),tokensPerHit:tp?tokens/tp:null}
}

// Paired, operator-adjudicated results. A threshold is a review gate, not evidence of significance.
export function evaluate({baseline,candidate,cases}){
  check([baseline,candidate].every(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))&&baseline!==candidate,
    'Use hashes distintos de versões congeladas')
  check(Array.isArray(cases)&&cases.length>0&&cases.length<=5000,'Faltam pares de validação')
  const sessions=new Set(),ids=new Set(),families=new Set(),before=[],after=[],lost=[]
  let controls=0
  for(const row of cases){
    check(key(row.id)&&!ids.has(row.id)&&key(row.family)&&validList(row.truth)&&row.split==='holdout'&&
      row.sameBudget===true&&row.independentReview===true&&label(row.evidence),'Par repetido, sem revisão ou fora da reserva')
    ids.add(row.id)
    families.add(row.family)
    if(!row.truth.length)controls++
    for(const [arm,dest] of [[row.before,before],[row.after,after]]){
      dest.push(score(arm,row.truth))
      check(!sessions.has(arm.session),'Reutilização de sessão')
      sessions.add(arm.session)
    }
    if(row.before.detected.some(id=>!row.after.detected.includes(id))||row.after.falsePositives>row.before.falsePositives)lost.push(row.id)
  }
  const a=combine(before),b=combine(after)
  const reasons=[]
  if(cases.length<10||controls<2||families.size<2||!b.tp)reasons.push('amostra insuficiente')
  if(lost.length||b.errors>a.errors)reasons.push('regressão em um ou mais pares')
  if(b.tp<=a.tp&&b.fp>=a.fp&&b.tokens>=a.tokens&&b.ms>=a.ms&&b.errors>=a.errors)reasons.push('nenhum ganho observado')
  if(b.tp===a.tp&&b.fp===a.fp&&(b.tokens>a.tokens||b.ms>a.ms))reasons.push('piora de eficiência sem ganho de detecção')
  return {baseline,candidate,pairs:cases.length,controls,families:families.size,before:a,after:b,lost,
    reasons,status:reasons.length?'blocked':'eligible-for-review',inputHash:digest(JSON.stringify(cases)),at:now()}
}

export function improve(ctx,cmd,input){
  const {dir,state:s}=ctx
  const report=sealed(ctx)
  const file=join(dir,'improvements.json')
  const history=existsSync(file)?read(file):[]
  check(history.every((item,i)=>item.previous===(history[i-1]?.hash??null)&&
    item.hash===digest(JSON.stringify([item.previous,item.record]))),'Histórico alterado')
  check((s.improvementHash??null)===(history.at(-1)?.hash??null),'Histórico divergente')
  let record
  if(cmd==='learn'){
    const {run,finding,external,category}=input
    const r=report.runs.find(x=>x.id===run)
    const f=report.findings.find(x=>x.id===finding)
    check((r||f||key(external))&&label(input.observation)&&label(input.evidence),'Indique um incidente e a evidência')
    if(run)check(r?.resultHash&&digest(readFileSync(join(dir,run,'result.json')))===r.resultHash,'Experimento ausente ou alterado')
    if(finding)check(f,'Achado ausente')
    if(external)check(key(external),'Identificador externo inválido')
    const cause=category??(r?.status==='error'?'execution':r&&!r.checked?'assertion':f?'review':'missing')
    check(Object.hasOwn(remedies,cause),'Categoria desconhecida')
    const suggestion=remedies[cause]
    const revision=digest(JSON.stringify([s.reportHash,cause,suggestion,label(input.observation),run,finding,external]))
    check(!history.some(h=>h.record.revision===revision),'Proposta já registrada')
    record={kind:'proposal',revision,at:now(),reportHash:s.reportHash,run,finding,external,cause,
      observation:label(input.observation),evidence:label(input.evidence),suggestion,status:'draft'}
  }else{
    check(history.some(h=>h.record.revision===input.proposal),'Proposta desconhecida')
    record={kind:'evaluation',proposal:input.proposal,...evaluate(input)}
    check(!history.some(h=>h.record.inputHash===record.inputHash),'Avaliação já registrada')
  }
  const previous=history.at(-1)?.hash??null
  const hash=digest(JSON.stringify([previous,record]))
  save(file,[...history,{record,previous,hash}])
  s.improvementHash=hash
  s.improvement={count:history.length+1,status:record.status,at:record.at}
  return record
}
