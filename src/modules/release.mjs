import { join } from 'node:path'
import { existsSync, writeFileSync } from 'node:fs'
import { safeLabel } from '../context/safety.mjs'
import { read, save, requireThat as check } from '../core/store.mjs'
import { sealed } from './review.mjs'
import { verifiedRetest } from './lifecycle.mjs'

const label=v=>safeLabel(v,650).replace(/[\r\n]+/g,' ').trim()
const md=v=>label(v).replace(/[\\`*_[\]<>#|!]/g,c=>'\\'+c)
export function release(ctx,input={}) {
  const {state:s,dir,mission:m}=ctx
  const a=s.analysis
  check(a,'Execute impact antes de gerar notas')
  const changes=a.changes??[]
  const titles={new:'Novidades',changed:'Alterações',fixed:'Correções'}
  const reviews=existsSync(join(dir,'reviews.json'))?read(join(dir,'reviews.json')):[]
  const version=label(input.version??m.version??'sem versão')
  const report=s.closed?sealed(ctx):null
  const notes=(input.entries??[]).map(entry=>{
    check(Object.hasOwn(titles,entry.type)&&label(entry.text),'Entrada de release inválida')
    check(Array.isArray(entry.changes)&&entry.changes.length&&entry.changes.every(k=>changes.some(c=>c.id===k)),'Associe alterações conhecidas')
    if(entry.type==='fixed'){
      const id=entry.finding
      check(/^F[1-9]\d*$/.test(id)&&report?.findings.some(f=>f.id===id),'Informe um achado selado para a correção')
      const review=reviews.findLast(r=>r.finding===id)
      check(review?.reportHash===s.reportHash&&review.verdict==='confirmed','Revisão confirmada obrigatória')
      const folder=join(dir,'bugs',id), bug=read(join(folder,'bug.json'))
      check(bug.finding===id&&bug.reportHash===s.reportHash,'Chamado inválido')
      check(verifiedRetest(folder,bug).fixed.version===version,'Reteste ausente para esta versão')
      return {type:entry.type,text:label(entry.text),finding:id,changes:[...new Set(entry.changes)]}
    }
    return {type:entry.type,text:label(entry.text),changes:[...new Set(entry.changes)]}
  })
  const outstanding=[]
  if(s.closed){
    for(const f of report.findings){
      if(notes.some(n=>n.finding===f.id))continue
      const review=reviews.findLast(r=>r.finding===f.id&&r.reportHash===s.reportHash)
      if(review?.verdict!=='refuted')outstanding.push({id:f.id,title:label(f.title),status:review?.verdict==='confirmed'?'confirmado na versão investigada':'aguarda revisão'})
    }
  }
  const ticket=[m.ticket?.id,m.ticket?.title].filter(Boolean).map(label).join(' · ')
  const technical=changes.map(c=>({id:c.id,source:label(c.source),repository:label(c.repository),status:label(c.status)}))
  const doc={schema:1,status:'draft',version,ticket,entries:notes,changes:technical,
    revisions:a.provenance?.repositories??[],outstanding,gaps:(a.gaps??[]).map(g=>label(g.code))}
  const lines=['# Notas da versão '+md(version),'','Rascunho local para revisão editorial. Nenhuma publicação foi feita.','']
  if(ticket)lines.push('## Demanda relacionada','',md(ticket),'')
  for(const [key,title] of Object.entries(titles)){
    const entries=notes.filter(n=>n.type===key)
    if(entries.length)lines.push('## '+title,'',...entries.map(n=>'- '+md(n.text)+' ('+[n.finding,...n.changes].filter(Boolean).map(md).join(', ')+')'),'')
  }
  if(!notes.length)lines.push('Ainda faltam descrições do efeito para o usuário. As alterações técnicas estão listadas abaixo.','')
  if(outstanding.length)lines.push('## Pontos de atenção na versão investigada','',...outstanding.map(f=>'- '+md(f.id)+' · '+md(f.title)+' ('+f.status+')'),'')
  lines.push('## Alterações técnicas','',...technical.map(c=>'- '+md(c.id)+' · '+md(c.repository)+' · '+md(c.source)+' ('+md(c.status)+')'))
  if(!technical.length)lines.push('Nenhum arquivo alterado identificado no intervalo informado.')
  for(const repo of doc.revisions)lines.push('','Revisão '+md(repo.repository)+' · '+md(repo.base)+' → '+md(repo.head))
  if(doc.gaps.length)lines.push('','## Limitações','',...doc.gaps.map(g=>'- '+md(g)))
  writeFileSync(join(dir,'release.md'),lines.join('\n')+'\n')
  save(join(dir,'release.json'),doc)
  return doc
}
