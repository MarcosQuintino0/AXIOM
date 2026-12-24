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

const notMeasured =
  'dizer que não foi medido não é risco: conclua pelo código ou pergunte ao dev o que o código não mostra'
const qaWork = 'conferir depois ou em outro ambiente é do QA: leve para "nao_verificado"'

/**
 * Excuses the reader cannot use: the source answers the first, and the second is QA work. A
 * business term, such as the approval ("homologação") of a contract, is not one of them.
 */
const excuses: [RegExp, string][] = [
  [
    /(?<!\p{L})não\s+(?:(?:foi|foram|está|estão|possível|conseguimos|deu|para)\s+)*(?:medi|medir|medimos|testar|testamos)(?!\p{L})/iu,
    notMeasured,
  ],
  [/(?<!\p{L})não\s+(?:foi|foram|está|estão)\s+(?:medid|testad)[oa]s?(?!\p{L})/iu, notMeasured],
  [/(?<!\p{L})não\s+(?:medid|testad)[oa]s?\s*(?:[.,;:!?)]|$)/iu, notMeasured],
  [/(?<!\p{L})sem\s+medição(?:\s+d[aeo]s?(?!\p{L})|\s*(?:[.,;:!?)]|$))/iu, notMeasured],
  [
    /(?<!\p{L})(?:acompanh|valid|verifi|confer|confir|test|monitor|observ)\p{L}*\s(?:[^.?!]{0,40}\s)?(?:em\s+homologação|(?:em|no)\s+(?:staging|hml|rls|ambiente\s+de\s+(?:teste|homologação)))(?!\p{L})/iu,
    qaWork,
  ],
  [/(?<!\p{L})QA\s+(?:precisa|deve|vai|tem)(?!\p{L})/iu, qaWork],
]

/** Each text is read alone, because an excuse can end where the text does. */
function refuseExcuses(fields: Fields, texts: readonly (string | undefined)[]): void {
  const found = excuses
    .filter(([pattern]) => texts.some((text) => text && pattern.test(text)))
    .map(([, message]) => message)
  for (const message of new Set(found)) fields.problems.add(fields.where, message)
}

/** An open risk asks the developer one question; an answered one brings its conclusion. */
function riskProblems({ situacao, conclusao, pergunta, motivo }: Risco): string[] {
  const unread = situacao === 'nao-verificado'
  const asks = unread || situacao === 'possivel-impacto'
  const rules: [boolean, string][] = [
    [unread && !motivo, 'risco não verificado precisa de "motivo": por que o código não responde'],
    [
      asks && !pergunta?.trim().endsWith('?'),
      'risco em aberto precisa de "pergunta" para o dev, terminada em "?"',
    ],
    [!asks && !conclusao, 'risco respondido precisa de "conclusao"'],
    [
      situacao === 'nenhum-impacto-encontrado' && pergunta !== undefined,
      'risco respondido não leva "pergunta"',
    ],
  ]
  return rules.flatMap(([broken, message]) => (broken ? [message] : []))
}

function checkRisk(fields: Fields, risk: Risco): void {
  const add = (message: string) => fields.problems.add(fields.where, message)
  if (!risk.evidencias.length)
    add('todo risco precisa de evidência; sem resposta, cite o que foi lido ou procurado')
  riskProblems(risk).forEach(add)
  const { alvo, conclusao, descricao, motivo, pergunta } = risk
  refuseExcuses(fields, [alvo, conclusao, descricao, motivo, pergunta])
}

function risk(fields: Fields, ids: ReadonlySet<string>): Risco {
  const found = {
    alvo: fields.text('alvo'),
    descricao: fields.text('descricao'),
    situacao: fields.choice('situacao', impactos),
    evidencias: fields.strings('evidencias'),
    ...optionalTexts(fields, ['conclusao', 'motivo', 'pergunta']),
  }
  requireKnown(fields, found.evidencias, ids)
  checkRisk(fields, found)
  return found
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
  const found: Partial<Record<Name, string>> = {}
  for (const name of names) if (fields.has(name)) found[name] = fields.text(name)
  return found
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
  const proposed = solution(fields.child('solucao'))
  // These also reach the ticket: a proof inside its risk, and the care when applying.
  const proofs = evidencias.filter((item) =>
    riscos.some((risk) => risk.evidencias.includes(item.id)),
  )
  refuseExcuses(fields, [...proofs.map((item) => item.mostra), ...(proposed.passos ?? [])])
  return {
    id,
    titulo: fields.text('titulo'),
    api: fields.text('api'),
    ...optionalTexts(fields, ['nome']),
    prioridade: fields.choice('prioridade', ['alta', 'media', 'baixa']),
    ...(fields.has('comparacao') ? { comparacao: fields.text('comparacao') } : {}),
    explicacao: fields.text('explicacao'),
    causa: { texto: causa.text('texto'), evidencias: cited },
    solucao: proposed,
    riscos,
    evidencias,
    condicoes: fields.text('condicoes'),
    nao_verificado: fields.strings('nao_verificado'),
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
    ...(fields.has('substituidas')
      ? {
          substituidas: fields.children('substituidas').map((item) => ({
            comparacao: item.text('comparacao'),
            motivo: item.text('motivo'),
          })),
        }
      : {}),
    sem_recomendacao: fields.children('sem_recomendacao').map((item) => ({
      api: item.text('api'),
      ...optionalTexts(item, ['nome']),
      motivo: item.text('motivo'),
      evidencias: item.strings('evidencias'),
    })),
    limites: fields.strings('limites'),
  }
}
