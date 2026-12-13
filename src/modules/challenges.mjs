import { canonicalDigest } from './scenario.mjs'

// Look for a simpler explanation that still fits the *observed* comparisons.
// Never return field names or data. A compatible model is only a question.
function copies(value, expected, path=[], matches=new Set()) {
  if (value === expected) matches.add(JSON.stringify(path))
  if (value && typeof value==='object' && path.length<8)
    for (const [k,v] of Object.entries(value)) copies(v, expected, [...path,k], matches)
  return matches
}

export function recordComparison(models, context, request, path, ref, value, passed) {
  const key=JSON.stringify([context,request.url,request.method??'GET',request.format??'json',request.pathSegments,path])
  if (!models.has(key)) models.set(key,{examples:[],constant:true})
  const model=models.get(key)
  if (model.skip) return
  if (!passed || !['number','boolean','string'].includes(typeof value) ||
      JSON.stringify(request.body).length>4096 || String(value).length>256) {
    model.skip=true
    return
  }
  const token=canonicalDigest(request.body)
  const fields=copies(request.body,value)
  if (!model.examples.length) {
    model.first=value
    model.token=token
    model.fields=fields
    model.examples.push(ref)
    return
  }
  if (value!==model.first) model.constant=false
  for (const field of model.fields) if (!fields.has(field)) model.fields.delete(field)
  if (token!==model.token && (model.examples.length===1 || value!==model.first)) model.examples[1]=ref
}

export function challenge(models) {
  for (const {skip,examples,constant,fields} of models.values()) {
    if (skip || examples.length<2 || (!constant && !fields.size)) continue
    return {examples,kind:constant?'constant':'copy',action:constant?
      'Estas entradas distintas admitiriam uma resposta fixa. Qual alteração válida obriga a regra a produzir outro resultado?':
      'Nestas leituras bastaria devolver um campo da entrada. Se houver transformação, escolha dados que obriguem o resultado a diferir de todos os operandos.'}
  }
}
