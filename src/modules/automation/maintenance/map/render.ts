import type { ProofState } from '../model.js'
import { chip, esc, facts, fold, plural } from './html.js'
import { label } from './labels.js'
import type { ApiMap } from './model.js'
import { renderGaps } from './render-gaps.js'
import { renderNow } from './render-now.js'
import { renderMatrix, renderOperations } from './render-operations.js'
import { renderReports } from './render-reports.js'
import { renderRules } from './render-scope.js'
import { style } from './style.js'

const NAVIGATION = [
  ['agora', 'O que fazer'],
  ['lacunas', 'Lacunas'],
  ['operacoes', 'Operações'],
  ['matriz', 'Matriz'],
  ['regras', 'Regras em geral'],
  ['sem-operacao', 'Fora de operação'],
  ['fila', 'Fila'],
  ['comparacao', 'Comparação'],
  ['historico', 'Histórico'],
  ['eficacia', 'Eficácia'],
  ['rodadas', 'Rodadas'],
  ['achados', 'Achados'],
  ['limites', 'Limites'],
]

/** Folder name of the project: the request may carry a whole path. */
function shortName({ project, delivery }: ApiMap) {
  const name = project.split(/[\\/]+/u).findLast((part) => part && !/^\.{1,2}$/u.test(part))
  return name ?? delivery.inventory?.product ?? 'projeto'
}

/** Identifiers and hashes that support an audit but do not help a first reading. */
function technical({ project, delivery }: ApiMap) {
  const { evidence, inventory, runs } = delivery
  const pairs: [string, string][] = [['Projeto', esc(project)]]
  if (evidence)
    pairs.push(
      ['Evidência', esc(evidence.id)],
      ['Entrega', esc(evidence.delivery)],
      ['Revisão do teste', esc(evidence.testRevision)],
    )
  if (runs.length) pairs.push(['Execuções (run)', esc(runs.join(', '))])
  if (inventory)
    pairs.push(
      ['Versão no inventário', esc(inventory.version)],
      ['Perfil', esc(inventory.profile)],
      [
        'Componentes',
        esc(
          Object.entries(inventory.components)
            .map(([name, version]) => `${name} ${version}`)
            .join(' · ') || 'não informados',
        ),
      ],
    )
  return fold('Identificação técnica', facts(pairs), 'tech')
}

function hero(map: ApiMap) {
  const { evidence, inventory } = map.delivery
  const context = [
    ...(inventory ? [`${inventory.product} · ${inventory.environment}`] : []),
    evidence
      ? `Execução ${label('freshness', evidence.freshness)}`
      : 'Nenhuma execução atual informada',
  ]
  return (
    `<header class="hero"><p class="eyebrow">Manutenção da suíte</p><h1>Mapa da API · ${esc(shortName(map))}</h1>` +
    '<p class="lead">O que a suíte automatizada prova sobre cada operação, regra por regra.</p>' +
    `<p class="hero-meta">Situação geral ${chip('status', map.status)} ` +
    `${context.map((text) => `<span>${esc(text)}</span>`).join(' ')}</p>` +
    `<p class="muted">Este mapa não concede aceite.</p>${technical(map)}</header>`
  )
}

/** Tone of a card that only matters when its number is not zero. */
const alarm = (total: number, tone: string) => (total ? tone : '')

function indicators({ summary }: ApiMap) {
  const { proofs, requirements } = summary
  const open = proofs.missing + proofs['not-executed']
  const complete = requirements > 0 && proofs.proven === requirements
  const items: [string, number | string, string, string][] = [
    [
      'Requisitos provados',
      `${proofs.proven} de ${requirements}`,
      'comparações exigidas e confirmadas',
      complete ? 'good' : '',
    ],
    ['Com falha', proofs.failed, 'requisitos', alarm(proofs.failed, 'bad')],
    ['Em dúvida', proofs.doubtful, 'requisitos', alarm(proofs.doubtful, 'doubt')],
    ['Sem prova', open, `requisitos, ${proofs['not-executed']} não executados`, alarm(open, 'gap')],
    ['Operações', summary.operations, `${summary.operationsWithoutRule} sem regra ligada`, ''],
    ['Regras', summary.rules, `${summary.rulesWithoutOperation} sem operação`, ''],
    [
      'Lacunas de família',
      summary.familyGaps,
      'tipos de teste exigidos e sem prova',
      alarm(summary.familyGaps, 'gap'),
    ],
  ]
  const cards = items.map(
    ([name, total, text, tone]) =>
      `<li${tone ? ` class="${tone}"` : ''}><span class="name">${esc(name)}</span> <b>${esc(total)}</b> <small>${esc(text)}</small></li>`,
  )
  const states: ProofState[] = ['proven', 'failed', 'doubtful', 'missing', 'not-executed']
  const parts = states
    .filter((state) => proofs[state])
    .map((state) => `<span class="${state}" style="flex:${proofs[state]}"></span>`)
  return (
    `<ul class="counts" aria-label="Contagens">${cards.join('')}</ul>` +
    (parts.length ? `<div class="bar" aria-hidden="true">${parts.join('')}</div>` : '')
  )
}

function glossary() {
  return fold(
    'Como ler este mapa',
    facts([
      ['Regra', 'O que o produto deve fazer, com a fonte que a define.'],
      ['Requisito', 'Uma comparação que o teste precisa fazer para provar a regra na operação.'],
      ['Caso', 'O teste automatizado que executa a comparação.'],
      ['Efeito', 'Consequência que precisa ser conferida, como o registro salvo.'],
      ['Família', 'Tipo de teste, como persistência ou concorrência.'],
      ['Sem prova', 'A comparação exigida não apareceu. Teste verde, sozinho, não basta.'],
    ]),
  )
}

/** Self-contained page: inline style, no script and no external resource. */
export function renderApiMap(map: ApiMap): string {
  const links = NAVIGATION.map(([id, text]) => `<li><a href="#${id}">${text}</a></li>`).join('')
  const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  const summary = plural(map.summary.operations, 'operação', 'operações')
  return (
    '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>Mapa da API · ${esc(shortName(map))}</title><style>${style}</style></head><body>` +
    '<a class="skip" href="#conteudo">Pular para o conteúdo</a><div class="shell">' +
    `<aside class="side"><p class="brand">QA Intelligence <span class="muted">${summary}</span></p>` +
    `<nav aria-label="Seções"><ul>${links}</ul></nav></aside>` +
    `<div class="page">${hero(map)}<main id="conteudo">${indicators(map)}${glossary()}` +
    `${renderNow(map)}${renderGaps(map)}${renderOperations(map)}${renderMatrix(map)}${renderRules(map)}` +
    `${renderReports(map)}</main></div></div></body></html>\n`
  )
}
