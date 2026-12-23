import type { Risco } from '../../../contracts/performance.js'
import { list } from './blocks.js'
import { environmentFacts } from './environment.js'
import { esc } from './format.js'
import type { ReportModel, Status } from './model.js'
import {
  anchor,
  apiTotal,
  block,
  fold,
  grid,
  inWords,
  mark,
  nameOf,
  ranked,
  riskMark,
  riskOrder,
  type Tone,
} from './panel-parts.js'
import { testsSection } from './panel-tests.js'
import { conclusion, nextActions } from './words.js'

const decisions: Record<Status, [Tone, 'check' | 'info' | 'dash', string]> = {
  comprovado: ['bom', 'check', 'Melhorar'],
  promissor: ['atencao', 'info', 'Acompanhar'],
  inconclusivo: ['atencao', 'info', 'Repetir o teste'],
  descartado: ['neutro', 'dash', 'Não mudar'],
  hipotese: ['neutro', 'info', 'Medir antes'],
}

/** Name of the API with its path under it, when they differ. */
function api(item: { api: string; nome?: string }, href?: string): string {
  const name = esc(nameOf(item))
  const title = href ? `<a href="#${esc(href)}">${name}</a>` : `<span>${name}</span>`
  return item.nome ? `${title}<code>${esc(item.api)}</code>` : title
}

function apisTable(model: ReportModel): string {
  const found = ranked(model).map(({ achado, situacao }) => [
    api(achado, anchor(achado.id)),
    esc(achado.titulo),
    `${mark(...decisions[situacao])}<span class="nota">${nextActions[situacao]}</span>`,
  ])
  const kept = model.sem_recomendacao.map((item) => [
    api(item),
    esc(item.motivo),
    mark('neutro', 'dash', 'Manter'),
  ])
  return grid({
    label: 'Análise de cada API',
    head: ['API', 'O que encontramos', 'Decisão'],
    rows: [...found, ...kept],
    size: 'larga',
  })
}

interface Point {
  risk: Risco
  names: Set<string>
  texts: Set<string>
}

/** Risks that ask for attention; the same point in several findings is told once. */
function attention(model: ReportModel): Point[] {
  const points = new Map<string, Point>()
  for (const { achado } of ranked(model))
    for (const risk of achado.riscos) {
      if (risk.situacao === 'nenhum-impacto-encontrado') continue
      const key = `${risk.situacao} ${risk.alvo.trim().toLowerCase()}`
      const point = points.get(key) ?? { risk, names: new Set(), texts: new Set() }
      point.names.add(nameOf(achado))
      point.texts.add(risk.descricao)
      if (risk.motivo) point.texts.add(risk.motivo)
      points.set(key, point)
    }
  return [...points.values()].sort(
    (left, right) => riskOrder(left.risk.situacao) - riskOrder(right.risk.situacao),
  )
}

function joined(names: readonly string[]): string {
  const last = names.at(-1) ?? ''
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${last}` : last
}

function toCheck(model: ReportModel): string {
  if (!model.achados.length) return ''
  const title = 'O que o dev precisa conferir'
  const points = attention(model)
  if (!points.length)
    return block(
      title,
      'Nos riscos analisados, nada foi encontrado. O que não foi analisado não aparece aqui.',
      '',
    )
  const table = grid({
    label: 'Pontos que o dev precisa conferir',
    head: ['Ponto', 'Vale para', 'Situação', 'O que sabemos'],
    rows: points.map(({ risk, names, texts }) => [
      esc(risk.alvo),
      esc(joined([...names])),
      riskMark(risk.situacao),
      [...texts].map((text) => `<span class="linha">${esc(text)}</span>`).join(''),
    ]),
    size: 'larga',
  })
  const fine = model.achados.some(({ achado }) =>
    achado.riscos.some((risk) => risk.situacao === 'nenhum-impacto-encontrado'),
  )
  return block(title, fine ? 'Nos outros riscos analisados, nada foi encontrado.' : '', table)
}

/** What every comparison shares appears once; the rest says which API it belongs to. */
function sharedFacts(model: ReportModel): string[] {
  const measured = model.achados.flatMap(({ achado, comparacao }) =>
    comparacao ? [{ api: achado.api, facts: environmentFacts(comparacao.ambiente) }] : [],
  )
  const common = (measured[0]?.facts ?? []).filter((fact) =>
    measured.every(({ facts }) => facts.includes(fact)),
  )
  const own = measured.flatMap(({ api: name, facts }) =>
    facts.filter((fact) => !common.includes(fact)).map((fact) => `${name} · ${fact}`),
  )
  return [...common, ...own]
}

function limits(model: ReportModel): string {
  const texts = [
    ...model.limites,
    'Os ganhos valem para este ambiente local; não são promessa para produção.',
    'O que não aparece nesta página não foi testado.',
  ]
  const facts = sharedFacts(model)
  const machine = facts.length ? fold('Onde foi medido', list(facts)) : ''
  return block('Limites e ambiente', '', `${list(texts)}${machine}`)
}

/** Second view: every API, every test, what is left to check and the limits. */
export function analysisView(model: ReportModel): string {
  const total = apiTotal(model)
  const title = total === 1 ? 'Análise da API' : `Análise das ${inWords(total)} APIs`
  return `<div class="vista" id="vista-analise"><header><h1>${title}</h1>
<p class="chamada">O que encontramos em cada uma, o que testamos e o que ainda falta conferir.</p>
<p>${esc(conclusion(model))}</p></header>
${total ? apisTable(model) : ''}
${testsSection(model)}
${toCheck(model)}
${limits(model)}</div>`
}
