import { requireThat as check } from '../core/store.mjs'
import { isDeepStrictEqual } from 'node:util'

const record = x => !!x && typeof x==='object' && !Array.isArray(x)
const keys = (x,allowed) => record(x) && Object.keys(x).every(k=>allowed.includes(k))

// Compile an explicit table into normal, auditable steps BEFORE budget and
// policy checks. Never infer a request, retry a mutation or evaluate code.
export function expandSamples(input) {
  if (record(input) && Object.hasOwn(input,'relations')) return expandRelations(input)
  if (!record(input)||!Object.hasOwn(input,'samples')) return input
  const {samples,...plan}=input
  check(!Object.hasOwn(plan,'steps')&&!Object.hasOwn(plan,'replay'),'Separe samples de steps e replay')
  check(keys(samples,['url','path','cases','sideEffectFree'])&&samples.sideEffectFree===true,
    'Confirme que a operação é um cálculo independente sem efeitos colaterais')
  const {url,path,cases}=samples
  check(typeof url==='string'&&/^\/(?!\/)/.test(url)&&!/[\\\s#]/.test(url),'Use um caminho local em samples')
  check(Array.isArray(path)&&path.length>0&&path.length<=12&&['body','status'].includes(path[0])&&
    path.every(k=>Number.isSafeInteger(k)&&k>=0||typeof k==='string'&&k.trim()&&k.length<=120),'Caminho de resposta inválido')
  check(Array.isArray(cases)&&cases.length>=2&&cases.length<=20,'Informe 2 a 20 casos')
  const unique=new Set()
  const actions=[],checks=[]
  const byOperation=new Map(),riskChecks=[]
  const operations=cases.some(row=>record(row)&&Object.hasOwn(row,'operation'))
  const risks=cases.some(row=>record(row)&&Object.hasOwn(row,'risk'))
  check(!operations||plan.operations===undefined,'Defina operações por linha ou no plano, nunca nos dois')
  check(!risks||(plan.riskChecks===undefined&&plan.probes===undefined),'Defina vínculos de risco por linha ou no plano')
  for(const [index,row] of cases.entries()){
    check(keys(row,['body','expected','operation','risk'])&&Object.hasOwn(row,'body')&&Object.hasOwn(row,'expected'),
      'Cada caso exige body e expected')
    check(literalExpectation(row.expected),'Informe uma expectativa literal')
    if (operations) {
      check(typeof row.operation==='string' && row.operation.trim(),'Informe operation em todas as linhas')
      if (!byOperation.has(row.operation)) byOperation.set(row.operation,[])
      byOperation.get(row.operation).push(index+1)
    }
    if (risks) {
      check(typeof row.risk==='string' && Array.isArray(plan.risks) && plan.risks.includes(row.risk),'Informe risk de run.risks em todas as linhas')
      riskChecks.push({risk:row.risk,step:cases.length+index+1})
    }
    const signature=JSON.stringify(row.body)
    check(signature!==undefined&&!unique.has(signature),'Amostra repetida ou ausente')
    unique.add(signature)
    const ref='sample'+(index+1)
    actions.push({action:'api',method:'POST',url,body:row.body,saveAs:ref})
    checks.push({action:'assert',actual:{ref,path},operator:'equals',expected:row.expected})
  }
  return {...plan,...(risks?{riskChecks}:{}),
    ...(operations?{operations:Array.from(byOperation,([name,steps])=>({name,steps}))}:{}),
    steps:[...actions,...checks]}
}

const relationOperators = new Set(['equals', 'notEquals', 'sameMultiset', 'greaterThan', 'lessThan'])

function literalExpectation(value) {
  if (record(value) && Object.hasOwn(value, 'ref')) return false
  try {
    return isDeepStrictEqual(value, JSON.parse(JSON.stringify(value)))
  } catch {
    return false
  }
}

function variantAssertion(row, actual, control, controlExpected) {
  check(keys(row, ['body', 'operator', 'expected', 'transform']) && Object.hasOwn(row, 'body') &&
    ['operator', 'expected', 'transform'].filter(key => Object.hasOwn(row, key)).length === 1,
    'Cada variante exige body e exatamente um de operator, expected ou transform')
  const assertion = { action: 'assert', actual, operator: 'equals' }
  if (Object.hasOwn(row, 'operator')) {
    check(relationOperators.has(row.operator), 'Comparação com o controle inválida')
    return { ...assertion, operator: row.operator, expected: control }
  }
  if (Object.hasOwn(row, 'expected')) {
    check(literalExpectation(row.expected), 'Informe uma expectativa literal para a variante')
    return { ...assertion, expected: row.expected }
  }

  const { transform } = row
  check(keys(transform, ['scale', 'offset']) && Object.keys(transform).length > 0,
    'Informe scale, offset ou ambos em transform')
  const { scale = 1, offset = 0 } = transform
  check([controlExpected, scale, offset].every(Number.isFinite) && literalExpectation(controlExpected),
    'Transform exige controle, scale e offset numéricos e finitos, com controle preservado no replay')
  const expected = controlExpected * scale + offset
  check(Number.isFinite(expected), 'Resultado de transform deve ser finito')
  // The control must first match its exact literal. Compiling from that literal
  // preserves the relation and gives replay the same numeric expectation.
  return { ...assertion, expected: expected === 0 ? 0 : expected, transform: { control, scale, offset } }
}

function expandRelations({relations,...plan}) {
  check(!['steps','samples','replay'].some(k=>Object.hasOwn(plan,k)), 'Separe relations de outros planos')
  check(keys(relations,['url','path','sideEffectFree','control','variants'])&&relations.sideEffectFree===true,
    'Relations exige um cálculo independente sem efeitos colaterais')
  const {url,path,control,variants}=relations
  check(typeof url==='string'&&/^\/(?!\/)/.test(url)&&!/[\\\s#]/.test(url),'Use um caminho local em relations')
  check(Array.isArray(path)&&path.length>0&&path.length<=12&&path[0]==='body'&&
    path.every(k=>Number.isSafeInteger(k)&&k>=0||typeof k==='string'&&k.trim()&&k.length<=120),
    'Informe o caminho da propriedade observada no corpo da resposta')
  check(keys(control,['body','expected'])&&Object.hasOwn(control,'body')&&Object.hasOwn(control,'expected')&&
    !(record(control.expected)&&Object.hasOwn(control.expected,'ref')),'Informe body e uma expectativa literal para o controle')
  check(Array.isArray(variants)&&variants.length>=1&&variants.length<=12,'Informe 1 a 12 variantes')
  const bodies=[control.body],steps=[]
  const value=ref=>({ref,path})
  function request(body,ref) {
    steps.push({action:'api',method:'POST',url,body,saveAs:ref},
      {action:'assert',actual:{ref,path:['status']},operator:'equals',expected:200})
  }
  request(control.body,'variant1')
  steps.push({action:'assert',actual:value('variant1'),operator:'equals',expected:control.expected})
  for(const [i,row] of variants.entries()){
    const ref='variant'+(i+2)
    const assertion=variantAssertion(row,value(ref),value('variant1'),control.expected)
    check(!bodies.some(b=>isDeepStrictEqual(b,row.body)),'Corpo da variante repetido')
    bodies.push(row.body)
    request(row.body,ref)
    steps.push(assertion)
  }
  return {...plan,steps}
}
