import type { Achado, AchadosFile, Evidencia, Risco } from '../../../contracts/performance.js'
import { impactos } from '../../../contracts/performance.js'
import { screenSlots } from './screens.js'
import { Fields, type Problems } from './shape.js'

const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function evidence(fields: Fields): Evidencia {
  const tipo = fields.choice('tipo', ['codigo', 'busca', 'arquivo'])
  const base = { id: fields.text('id'), mostra: fields.text('mostra') }
  if (tipo === 'arquivo') return { ...base, tipo, arquivo: fields.text('arquivo') }
  if (tipo === 'busca')
    return {
      ...base,
      tipo,
      texto: fields.text('texto'),
      ocorrencias: fields.strings('ocorrencias'),
    }
  const linha = fields.number('linha')
  if (!Number.isInteger(linha) || linha < 1)
    fields.problems.add(fields.where, '"linha" começa em 1')
  return { ...base, tipo, arquivo: fields.text('arquivo'), linha, trecho: fields.text('trecho') }
}

function risk(fields: Fields, ids: ReadonlySet<string>): Risco {
  const situacao = fields.choice('situacao', impactos)
  const evidencias = fields.strings('evidencias')
  const motivo = fields.has('motivo') ? fields.text('motivo') : undefined
  if (situacao === 'nao-verificado' && !motivo)
    fields.problems.add(fields.where, 'risco não verificado precisa de "motivo"')
  if (situacao !== 'nao-verificado' && !evidencias.length)
    fields.problems.add(fields.where, 'todo risco verificado precisa de evidência')
  requireKnown(fields, evidencias, ids)
  return {
    alvo: fields.text('alvo'),
    descricao: fields.text('descricao'),
    situacao,
    evidencias,
    ...(motivo === undefined ? {} : { motivo }),
  }
}

function requireKnown(fields: Fields, cited: string[], ids: ReadonlySet<string>): void {
  for (const id of cited)
    if (!ids.has(id)) fields.problems.add(fields.where, `evidência "${id}" citada não existe`)
}

/** Fields that only some findings bring. */
function optionalTexts<Name extends string>(
  fields: Fields,
  names: readonly Name[],
): Partial<Record<Name, string>> {
  const found = names.filter((name) => fields.has(name)).map((name) => [name, fields.text(name)])
  return Object.fromEntries(found) as Partial<Record<Name, string>>
}

function solution(fields: Fields): Achado['solucao'] {
  return {
    texto: fields.text('texto'),
    alternativa: fields.text('alternativa'),
    ...optionalTexts(fields, ['hoje', 'muda', 'motivo']),
    ...(fields.has('passos') ? { passos: fields.strings('passos') } : {}),
  }
}

function screens(fields: Fields): NonNullable<Achado['telas']> {
  const slots = optionalTexts(fields, screenSlots)
  for (const [slot, id] of Object.entries(slots))
    if (typeof id === 'string' && id && !safeId.test(id))
      fields.problems.add(fields.where, `"${slot}" só aceita letras, números, . _ -`)
  return { uso: fields.text('uso'), ...slots }
}

function finding(fields: Fields): Achado {
  const id = fields.text('id')
  if (id && !safeId.test(id))
    fields.problems.add(fields.where, '"id" só aceita letras, números, . _ -')
  const evidencias = fields.children('evidencias').map(evidence)
  const ids = new Set(evidencias.map((item) => item.id))
  if (ids.size !== evidencias.length)
    fields.problems.add(fields.where, 'há evidências com o mesmo id')
  const causa = fields.child('causa')
  const cited = causa.strings('evidencias')
  if (!cited.length) causa.problems.add(causa.where, 'a causa precisa de evidência')
  requireKnown(causa, cited, ids)
  const riscos = fields.children('riscos').map((item) => risk(item, ids))
  if (!riscos.length)
    fields.problems.add(fields.where, 'lista de riscos vazia: diga o que foi verificado')
  return {
    id,
    titulo: fields.text('titulo'),
    api: fields.text('api'),
    ...optionalTexts(fields, ['nome']),
    prioridade: fields.choice('prioridade', ['alta', 'media', 'baixa']),
    ...(fields.has('comparacao') ? { comparacao: fields.text('comparacao') } : {}),
    explicacao: fields.text('explicacao'),
    causa: { texto: causa.text('texto'), evidencias: cited },
    solucao: solution(fields.child('solucao')),
    riscos,
    evidencias,
    condicoes: fields.text('condicoes'),
    nao_verificado: fields.strings('nao_verificado'),
    reproduzir: fields.strings('reproduzir'),
    criterios_de_aceite: fields.strings('criterios_de_aceite'),
    desfazer: fields.text('desfazer'),
    ...(fields.has('telas') ? { telas: screens(fields.child('telas')) } : {}),
  }
}

/** Validate the whole findings file written by the agent. */
export function parseFindings(value: unknown, problems: Problems): AchadosFile {
  const fields = new Fields(value, 'achados.json', problems)
  fields.choice('formato', ['performance-achados-v1'])
  const achados = fields.children('achados').map(finding)
  const ids = new Set(achados.map((item) => item.id.toLowerCase()))
  if (ids.size !== achados.length) problems.add('achados.json', 'há achados com o mesmo id')
  const whole = optionalTexts(fields, ['conjunto'])
  if (whole.conjunto && !safeId.test(whole.conjunto))
    problems.add('achados.json', '"conjunto" só aceita letras, números, . _ -')
  return {
    formato: 'performance-achados-v1',
    achados,
    ...whole,
    sem_recomendacao: fields.children('sem_recomendacao').map((item) => ({
      api: item.text('api'),
      ...optionalTexts(item, ['nome']),
      motivo: item.text('motivo'),
      evidencias: item.strings('evidencias'),
    })),
    limites: fields.strings('limites'),
  }
}
