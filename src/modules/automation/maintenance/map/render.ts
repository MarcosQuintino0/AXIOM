import { chip, esc, facts, fold } from './html.js'
import { icon, type IconName, sprite } from './icons.js'
import type { ApiMap } from './model.js'
import { renderCoverage } from './render-coverage.js'
import { renderGaps } from './render-gaps.js'
import { renderMatrix } from './render-matrix.js'
import { renderNow } from './render-now.js'
import { renderOperations } from './render-operations.js'
import { renderOverview } from './render-overview.js'
import { renderReports } from './render-reports.js'
import { renderReviews } from './render-reviews.js'
import { renderRules } from './render-scope.js'
import { style } from './style.js'

const TABS = [
  ['visao-geral', 'Visão geral'],
  ['matriz', 'Mapa de cobertura'],
  ['revisoes', 'Revisões'],
  ['secoes', 'Todas as seções'],
]

const NAVIGATION = [
  ['agora', 'O que fazer'],
  ['matriz', 'Mapa de cobertura'],
  ['lacunas', 'Lacunas'],
  ['campos-acesso', 'Campos e acesso'],
  ['operacoes', 'Operações'],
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

const THEMES: [id: string, text: string, symbol: IconName][] = [
  ['tema-sistema', 'Seguir o sistema', 'system'],
  ['tema-claro', 'Claro', 'sun'],
  ['tema-escuro', 'Escuro', 'moon'],
]

const LOGO =
  '<svg class="logo" viewBox="0 0 38 36" aria-hidden="true" focusable="false">' +
  '<circle cx="18" cy="18" r="12.5" fill="none" stroke="currentColor" stroke-width="10"></circle>' +
  '<path d="M20 22L38 35H20z" fill="currentColor"></path></svg>'

const links = (items: string[][]) =>
  items.map(([id, text]) => `<li><a href="#${id}">${text}</a></li>`).join('')

/** Folder name of the project: the request may carry a whole path. */
function shortName({ project, delivery }: ApiMap) {
  const name = project.split(/[\\/]+/u).findLast((part) => part && !/^\.{1,2}$/u.test(part))
  return name ?? delivery.inventory?.product ?? 'projeto'
}

/** Native radios: the style sheet reads the choice, so the page needs no script. */
function themes() {
  const options = THEMES.map(
    ([id, text, symbol], position) =>
      `<label title="${text}"><input type="radio" name="tema" id="${id}"${position ? '' : ' checked'}>` +
      `<span>${icon(symbol)}<span class="sr">${text}</span></span></label>`,
  )
  return `<fieldset class="theme"><legend class="sr">Tema</legend>${options.join('')}</fieldset>`
}

function topbar() {
  return (
    `<header class="topbar"><div class="wrap"><p class="brand">${LOGO}QA Intelligence</p>` +
    `<nav aria-label="Principal"><ul class="tabs">${links(TABS)}</ul></nav>${themes()}</div></header>`
  )
}

function hero(map: ApiMap) {
  const { inventory } = map.delivery
  const version = inventory ? ` <i>/</i> versão ${esc(inventory.version)}` : ''
  return (
    `<header class="hero"><div><h1>Cobertura de APIs <span class="crumb">${esc(shortName(map))}${version}</span></h1>` +
    `<p class="hero-meta">Situação geral ${chip('status', map.status)} ` +
    '<span>Este mapa não concede aceite.</span></p></div>' +
    `<a class="button" href="#matriz">Explorar mapa ${icon('arrow')}</a></header>`
  )
}

function footer(map: ApiMap) {
  const { inventory } = map.delivery
  const place = inventory ? ` / ${inventory.product} / ${inventory.environment}` : ''
  return (
    '<footer class="foot"><p>Página local, sem scripts nem chamadas externas. <a href="#visao-geral">Voltar ao início</a></p>' +
    `<p class="mono">${esc(`QA Intelligence / ${shortName(map)}${place}`)}</p></footer>`
  )
}

/** Self-contained page: inline style, no script and no external resource. */
export function renderApiMap(map: ApiMap): string {
  const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  return (
    '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>Cobertura de APIs · ${esc(shortName(map))}</title><style>${style}</style></head><body>` +
    `<a class="skip" href="#conteudo">Pular para o conteúdo</a>${sprite()}${topbar()}` +
    `<div class="wrap page">${hero(map)}<main id="conteudo">${renderOverview(map)}` +
    `<nav id="secoes" aria-label="Seções" class="index"><h2>Todas as seções</h2><ul>${links(NAVIGATION)}</ul></nav>` +
    `${glossary()}${renderNow(map)}${renderMatrix(map)}${renderReviews(map)}${renderGaps(map)}` +
    `${renderCoverage(map)}${renderOperations(map)}${renderRules(map)}${renderReports(map)}</main>${footer(map)}</div></body></html>\n`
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
