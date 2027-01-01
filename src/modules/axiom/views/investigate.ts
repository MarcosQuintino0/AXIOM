/** Investigações of a registered product: one field to ask, then everything already investigated. */
import {
  blank,
  href,
  sectionTitle,
  sheet,
  surface,
  textArea,
  v2Link,
} from '../design/components.js'
import { part } from '../design/v2-detail.js'
import type { Investigations } from '../investigate/desk.js'
import { guardedForm, missingList, recordEntry } from './investigate-parts.js'
import type { Props } from './props.js'
import { reports } from './reports.js'

const maxRequest = 10_000

/** One field and one button. What a refused request had written is not lost. */
function question({ key, center, params }: Props, missing: readonly string[]) {
  const written = center?.notice(params.get('notice'))?.values.get('request') ?? ''
  const field = textArea({
    name: 'request',
    label: 'Escreva com as suas palavras',
    value: written,
    rows: 4,
    maxLength: maxRequest,
    help: 'Exemplos: “procure bugs na tela de pedidos” ou “está certo que o desconto some quando edito o pedido?”. Para um chamado, abra o chamado no Painel e clique em Investigar.',
  })
  const ask = guardedForm(missing, {
    csrf: key,
    op: 'investigate',
    id: '',
    label: 'Investigar',
    icon: 'scan-search',
    kind: 'primary',
    bodyHtml: field,
  })
  return surface(
    `<h2>O que você quer investigar?</h2>${missing.length ? missingList(missing) : ''}${ask}<p class="v2-fine">A AXIOM lê o código, sobe o sistema em uma cópia descartável, testa e escreve o parecer com as provas. O produto não é alterado e nada é publicado. O pedido e o código lido vão para o Claude, na sua conta.</p>`,
    'v2-ask',
  )
}

function recorded(desk: Investigations) {
  const records = desk.list()
  const list = records.length
    ? sheet(records.map(recordEntry))
    : blank({
        icon: 'scan-search',
        title: 'Nenhuma investigação ainda',
        text: 'O andamento e o parecer de cada uma ficam guardados aqui, neste computador.',
      })
  return part('investigacoes', sectionTitle('Já investigado', records.length) + list)
}

/** The simulated tickets keep their own records, in the page that existed before. */
function simulated({ space }: Props) {
  if (!space.journal.recent().length) return ''
  const link = v2Link({
    href: href('reports'),
    label: 'Ver os testes de chamados simulados',
    icon: 'history',
    kind: 'link',
  })
  return `<p class="v2-fine">${link}</p>`
}

/** Entry of the investigations. A product without them opens the recorded flows. */
export function investigations(props: Props) {
  const { investigations: desk } = props.space
  if (!desk) return reports(props)
  return `<div class="v2-wide v2-investigate">${question(props, desk.missing())}<section class="v2-section" aria-label="Já investigado">${recorded(desk)}</section>${simulated(props)}</div>`
}
