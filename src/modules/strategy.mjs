// These are prompts for independent observations, never proof of persistence.
export function followEffects(plan,result) {
  if (result.status!=='passed' || result.unsettledNetwork?.length) return undefined
  const steps=plan.steps
  const write=steps.findLastIndex(s=>s.action==='api' && ['PUT','PATCH','DELETE'].includes(s.method))
  if (write<0) return undefined
  const observation=result.observations?.find(o=>o.step===write+1 && o.action==='api')
  if (!Number.isInteger(observation?.value?.status)) return undefined
  const reads=new Set()
  for(const item of result.observations??[]) {
    if(item.step<=write+1)continue
    const s=steps[item.step-1]
    if(s?.action!==item.action)continue
    if(s.action==='assert') {
      if (s.actual?.target) return undefined
      if ([s.actual,s.expected].some(v=>v?.ref && reads.has(v.ref) && v.path?.[0]!=='status')) return undefined
    }
    if(s.saveAs && s.saveAs===item.saveAs && (['database','text','cells','inspect','snapshot'].includes(s.action) ||
      (s.action==='api' && (s.method??'GET')==='GET'))) reads.add(s.saveAs)
  }
  const refused=observation.value.status>=400
  return {step:write+1,method:steps[write].method,
    action:refused ? 'Confira por leitura independente se a recusa preservou o estado anterior. Não repita a escrita.' :
      'Se a operação deve persistir, confira o efeito em nova leitura pelo identificador ou em outro consumidor. Preserve os dados de preparação.'}
}

// A suggestion cannot run a request. The investigator must first establish
// that batching is allowed and supply each independent expectation.
export function strategy({state,mission}, {left,portfolio,flows,cases=[]}, result) {
  if (left.stop || left.steps < 2) return null
  const runs=state.runs
  const recent=runs.at(-1)
  const signals = runs.filter(r=>r.failureKey && !r.incompleteNetwork && !r.replayOf)
  const phase = left.runs===1 || left.steps<6 ? 'confirm' :
    mission.mode==='ticket' ? 'reproduce' :
    portfolio && portfolio.unprobed && runs.length*3<=runs.length+left.runs ? 'survey' : 'contrast'
  if (result.status==='error' || recent.incompleteNetwork)
    return {phase:'recover',action:'Recupere a última leitura válida. Corrija a preparação e retome só a verificação afetada.'}
  if (phase==='confirm') return {phase, action: signals.length ?
    'Use digest. Confirme o sintoma com exigência mais clara e controle válido. Repita a operação apenas se for seguro.' :
    'Confira a regra de maior impacto por um caminho diferente. Registre a lacuna se o saldo for insuficiente.'}
  if (phase==='reproduce') return {phase,action:signals.length ?
    'Mude apenas a precondição do chamado. Verifique por outra via se o efeito persistiu.' :
    'Compare a reprodução mínima do sintoma relatado com o controle vizinho.'}
  const deferred = cases.filter(c=>c.priority==='high' && c.status==='open')
    .sort((a,b)=>b.weight-a.weight)[0]
  const investigating = cases.find(c=>c.status==='divergence' &&
    c.evidence?.some(e=>e.run===recent.id && e.outcome==='failed') &&
    new Set(c.evidence.filter(e=>e.outcome==='failed').map(e=>e.run)).size>=2)
  const pivot = !flows && deferred && (cases.some(c=>c.status==='repeated') || investigating)
  const action = pivot ?
    'Confira se as divergências têm controle e regra independente. Se já isolou o efeito, retome '+deferred.id+' e teste a condição que separa as previsões.' :
    phase==='survey' ? 'Comece pelas responsabilidades sem observação. Use controles com resultados diferentes.' :
    signals.length>1 ? 'Há várias divergências. Priorize a de regra mais clara. Para ampliar, varie uma dimensão ainda intocada.' :
    'Se as duas explicações ainda cabem no resultado, varie a condição decisiva e confira o efeito. Se já isolou o sintoma, retome outra hipótese.'
  if (flows || !portfolio || !result.observations?.some(o=>o.action==='api') ||
    result.observations.some(o=>!['assert','api'].includes(o.action))) return {phase,action}
  // Reserve one run and up to six steps for a minimal confirmation.
  const pairs=Math.min(20,Math.floor((left.steps-6)/(2*(left.runs-1))))
  if (pairs<3) return {phase,action}
  return {phase,action,capacity:pairs,
    note:'Se forem cálculos independentes sem efeitos colaterais, cabem cerca de '+pairs+
      ' casos de dois passos por execução antes da confirmação. Use samples, confira primeiro os controles. Evite variações redundantes.'}
}
