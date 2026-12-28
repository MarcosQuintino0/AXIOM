/** Configurações: appearance, laboratory scenarios and the pages that prepare the product. */
import {
  blockTitle,
  esc,
  href,
  lucide,
  type LucideName,
  sheet,
  sheetEntry,
  surface,
  v2Form,
  v2Link,
} from '../design/components.js'
import { proofSettings } from './proof-settings.js'
import type { Props } from './props.js'

const palettes = [
  ['azul', 'Azul'],
  ['lagoa', 'Lagoa'],
  ['ambar', 'Âmbar'],
  ['orquidea', 'Orquídea'],
] as const

/** The script marks the choice of this browser. The server never knows it. */
function appearance() {
  const mode = (id: string, label: string, symbol: LucideName) =>
    `<button type="button" data-mode="${id}" aria-pressed="false">${lucide(symbol, 17)}${label}</button>`
  const tone = ([id, label]: (typeof palettes)[number]) =>
    `<button type="button" class="v2-tone" data-tone="${id}" aria-pressed="false"><span class="v2-sample" data-palette="${id}" aria-hidden="true"><i></i><i></i><i></i></span><span class="v2-tone-name">${label}${lucide('check', 16)}</span></button>`
  return surface(
    `${blockTitle('palette', 'Aparência')}<div class="v2-scheme" role="group" aria-label="Modo">${mode('light', 'Claro', 'sun')}${mode('dark', 'Escuro', 'moon')}</div><div class="v2-tones" role="group" aria-label="Paleta">${palettes.map(tone).join('')}</div><p class="v2-fine">A escolha fica guardada neste navegador.</p>`,
  )
}

const scenario = (title: string, text: string, actionHtml: string) =>
  `<div class="v2-scenario"><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div>${actionHtml}</div>`

/** Fictional arrivals and a real run of the synthetic suite. */
function deskScenarios({ space, key }: Props) {
  const { desk, failures } = space.options
  const first = desk?.catalog.tickets[0]
  if (!desk || !first) return ''
  const receive = (id: string, label: string) =>
    v2Form({ csrf: key, op: 'mission-receive', id, label, icon: 'inbox' })
  const suite = failures
    ? scenario(
        'Automação com falha',
        'Roda os testes de tela no navegador, contra o Mercado Demo. Duas falhas são esperadas.',
        v2Form({ csrf: key, op: 'failure-run', id: '', label: 'Rodar testes', icon: 'play' }),
      )
    : ''
  return (
    scenario(
      `Um chamado: ${first.title}`,
      `O chamado #${first.number} entra na fila como se tivesse chegado do Zoho.`,
      receive('one', 'Receber chamado'),
    ) +
    scenario(
      'Lote de chamados',
      `Os ${desk.catalog.tickets.length} chamados fictícios entram de uma vez.`,
      receive('batch', 'Receber lote'),
    ) +
    suite
  )
}

/** Only a demonstration has scenarios. A product of the person never offers them here. */
function scenarios(props: Props) {
  const { space, center } = props
  if (!space.options.demo) return ''
  const elsewhere = center?.market && center.addressOf(center.market)
  const demo =
    !space.options.desk && elsewhere
      ? scenario(
          'Mercado Demo',
          'Produto fictício com chamados, laboratório e falhas de automação para ensaiar.',
          v2Link({ href: elsewhere, label: 'Abrir Mercado Demo', icon: 'store' }),
        )
      : ''
  const body = deskScenarios(props) + demo
  if (!body) return ''
  return `<section class="v2-surface" id="cenarios">${blockTitle('flask-conical', 'Cenários de laboratório')}<p>Servem só para demonstração. Nada é enviado ao Zoho nem aos repositórios.</p>${body}</section>`
}

type Destination = readonly [view: string, title: string, detail: string, icon: LucideName]
const products: Destination = ['products', 'Produtos', 'Cadastrar e trocar de produto', 'package']
const product: readonly Destination[] = [
  products,
  ['connections', 'Conexões', 'Fontes, acessos e assistentes de IA', 'link'],
]
const integrations: readonly Destination[] = [
  products,
  ['connections', 'Integrações', 'Zoho Sprints e outras fontes deste produto', 'link'],
]
const mapNotices: Destination = [
  'coverage-watch',
  'Avisos do mapa de cobertura',
  'O que avisar quando uma fonte mudar',
  'bell',
]
const records: readonly Destination[] = [
  ['activities', 'Chamados', 'Todos os chamados, com filtros e busca', 'list'],
  ['suites', 'Automações', 'Resultado e tendência de cada automação', 'layers'],
  ['runs', 'Execuções', 'O que está rodando e o que já rodou', 'history'],
  ['reports', 'Pareceres', 'Todos os resultados registrados', 'file-check-2'],
]
const list = (icon: LucideName, title: string, items: readonly Destination[]) =>
  surface(
    blockTitle(icon, title) +
      sheet(
        items.map(([view, name, detail, symbol]) =>
          sheetEntry({ href: href(view), title: name, detail, icon: symbol }),
        ),
      ),
  )

function productLinks({ space }: Props) {
  if (!space.product) return product
  return space.coverage?.map ? [...integrations, mapNotices] : integrations
}

/** Configurações. */
export const settings = (props: Props) =>
  `<div class="v2-reader v2-settings">${appearance()}${proofSettings(props)}${scenarios(props)}${list('settings', 'Produto e conexões', productLinks(props))}${list('archive', 'Registros completos', records)}</div>`
