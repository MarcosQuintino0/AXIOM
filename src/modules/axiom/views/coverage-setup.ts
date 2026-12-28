/** Sources of the map, its versions and the notices about changes. */
import type { Coverage } from '../coverage/engine.js'
import type { CoverageMap, SourceGroup, WatchGroup } from '../coverage/model.js'
import { declaredVersion } from '../coverage/sources.js'
import { backLink, esc, href, v2Form, v2Link } from '../design/components.js'
import { callout, type CoverageProps, group, heading, list } from './coverage-parts.js'
import type { Props } from './props.js'

type Option<Value extends string> = readonly [Value, string, string]

const sources: readonly Option<SourceGroup>[] = [
  ['frontend', 'Código do frontend', 'Revela as telas do produto.'],
  ['documents', 'Documentos e Biblioteca', 'Trazem as regras aprovadas, com o trecho de origem.'],
  ['contract', 'Contrato da API', 'Arquivo OpenAPI em JSON. Gera os casos de limite e tipo.'],
  ['tickets', 'Chamados já lidos', 'Viram dúvidas a confirmar, nunca resultado esperado.'],
]
const notices: readonly Option<WatchGroup>[] = [
  ['rules', 'Regras e documentos', 'Documentos, contrato da API e Biblioteca.'],
  ['code', 'Código do produto', 'Arquivos que formam as telas.'],
  ['tests', 'Testes automatizados', 'Arquivos do repositório de testes.'],
]

const option =
  <Value extends string>(name: string, picked: readonly Value[]) =>
  ([value, title, detail]: Option<Value>) =>
    `<label class="v2-cov-option"><input type="checkbox" name="${name}" value="${value}"${picked.includes(value) ? ' checked' : ''}><span class="v2-cov-grow"><strong>${title}</strong><small>${detail}</small></span></label>`

/** What the map reads and what it never does, before it starts. */
const firstReading = () =>
  callout({
    icon: 'shield-check',
    html: '<b>Como o mapa começa</b><p>O AXIOM lê as pastas locais vinculadas a este produto, sem alterar nada e sem IA. Cada caso mostra a regra de origem. O que não tem regra vira dúvida e fica fora da conta. O produto pode começar sem nenhum teste.</p>',
  })

function versions({ coverage, key }: Props & { coverage: Coverage }) {
  const others = coverage.versions.filter((version) => version !== coverage.map?.version)
  if (!others.length) return ''
  const rows = others.map(
    (version) =>
      `<div class="v2-cov-row"><span class="v2-cov-grow"><strong>Versão ${esc(version)}</strong><small>Seleção, decisões e fotos próprias</small></span>${v2Form({ csrf: key, op: 'coverage-open', id: version, label: 'Abrir', name: `Abrir versão ${version}` })}</div>`,
  )
  return group('Outras versões mapeadas', list(rows))
}

/** Values of a refused form, so that nothing has to be typed again. */
function refused({ params, center }: Props) {
  const values = center?.notice(params.get('notice'))?.values
  return values?.get('op') === 'coverage-start' ? values : undefined
}

function pickedOf(sent: URLSearchParams | undefined, map: CoverageMap | undefined) {
  const all = sources.map(([value]) => value)
  if (!sent) return map?.picked ?? all
  const wanted = sent.getAll('picked')
  return all.filter((value) => wanted.includes(value))
}

function setupForm(props: Props & { coverage: Coverage }) {
  const { coverage, key, params } = props
  const { map, material } = coverage
  const sent = refused(props)
  const suggested = declaredVersion(material?.files ?? [])
  const version = [sent?.get('version'), params.get('version'), map?.version, suggested].find(
    Boolean,
  )
  const help = suggested
    ? `O package.json do produto informa ${suggested}.`
    : 'O produto não informa a versão. Escreva a que está em teste.'
  const picks = sources.map(option('picked', pickedOf(sent, map))).join('')
  const bodyHtml = `<label class="v2-cov-field"><span>Versão do produto</span><input class="input" name="version" maxlength="60" required value="${esc(version ?? '')}"><small>${esc(help)} Cada versão tem o seu mapa.</small></label><fieldset class="v2-cov-options"><legend>Fontes para ler</legend>${picks}</fieldset>`
  return v2Form({
    ...{ csrf: key, op: 'coverage-start', id: '', bodyHtml, icon: 'scan-search', kind: 'primary' },
    label: 'Mapear fontes selecionadas',
  })
}

/** Mapear um produto: it also changes the sources of a map that already exists. */
export function coverageSetup(props: Props & { coverage: Coverage }) {
  const { coverage } = props
  const { map } = coverage
  const back = map
    ? backLink(href('coverage'), 'Mapa de cobertura')
    : backLink(href('home'), 'Painel')
  const title = map ? 'Fontes do mapa' : 'Mapear um produto'
  const head = back + heading(title, coverage.productName)
  const damaged = coverage.damaged
    ? callout({
        ...{ icon: 'triangle-alert', warn: true },
        html: `<b>${esc(coverage.problem)}</b><p>Você pode mapear outra versão.</p>`,
      })
    : ''
  const body = coverage.readable
    ? `<div class="v2-cov-form">${setupForm(props)}</div>`
    : callout({
        icon: 'folder',
        html: '<b>Falta a pasta local do produto.</b><p>O mapa lê os repositórios vinculados neste computador. Vincule o do produto e, se existir, o dos testes.</p>',
        actionHtml: v2Link({ href: href('repos'), label: 'Abrir repositórios', kind: 'primary' }),
      })
  return `<div class="v2-cov v2-cov-reader">${head}${damaged}${map ? '' : firstReading()}${body}${versions(props)}</div>`
}

/** Avisos do mapa. */
export function coverageWatch(props: CoverageProps) {
  const { coverage, key } = props
  const bodyHtml = `<fieldset class="v2-cov-options"><legend>Avisar quando houver mudanças em</legend>${notices.map(option('watch', coverage.watch)).join('')}</fieldset>`
  const form = v2Form({
    ...{ csrf: key, op: 'coverage-watch', id: '', bodyHtml },
    ...{ label: 'Salvar avisos', icon: 'check', kind: 'primary' },
  })
  const note =
    '<p class="v2-fine">A conferência acontece ao abrir o Painel ou o mapa. Ela compara os arquivos e não usa IA. Sem mudança, nenhum aviso aparece. O mapa sempre mostra a mudança, mesmo com o aviso desligado.</p>'
  return `<div class="v2-cov v2-cov-reader">${backLink(href('coverage-changes'), 'Atualizações do mapa')}${heading('Avisos do mapa', coverage.productName)}<div class="v2-cov-form">${form}</div>${note}</div>`
}
