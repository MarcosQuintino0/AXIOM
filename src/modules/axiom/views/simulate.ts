import {
  empty,
  entry,
  href,
  icon,
  notice,
  pageHeader,
  panel,
  split,
  textLink,
} from '../design/components.js'
import { readSamples, type Samples } from '../samples.js'
import type { Props } from './props.js'
import { arrivalForm, draftOf } from './simulate-form.js'

const chosenMark = () => `<span class="badge tone-idle">${icon('check', 15)}Escolhido</span>`

/** Ready tickets and the empty one. Choosing is a link that fills the form on the server. */
function scenarios({ items, reason }: Samples, chosen: number) {
  const item = (title: string, detail: string, index: number) =>
    entry({
      href: href('simulate', index < 0 ? {} : { sample: index }),
      title,
      detail,
      asideHtml: index === chosen ? chosenMark() : '',
    })
  const list = items.map((sample, index) => item(sample.name, sample.summary, index)).join('')
  const why = reason ? notice('idle', reason) : ''
  const own = item('Escrever o meu', 'Começa com os campos vazios.', -1)
  return panel('Escolha um cenário', `${why}<div>${list}${own}</div>`)
}

const next = () =>
  panel(
    'O que vai acontecer',
    '<ol><li>O chamado aparece em Novos, com aviso no Panorama.</li><li>Você abre o chamado e inicia o fluxo.</li><li>Com versão e testes, a AXIOM mostra o plano e espera a sua aprovação.</li><li>Os testes rodam no laboratório e o parecer é registrado.</li></ol>' +
      notice('idle', 'Fica marcado como Simulado nas telas. Nada é enviado ao Zoho.', {
        icon: 'lock',
      }),
  )

const back = () =>
  `<div>${textLink({ href: href('activities'), label: 'Chamados', icon: 'back' })}</div>`

function unavailable() {
  return (
    back() +
    pageHeader({ title: 'Simular chamado' }) +
    panel(
      'Simulação indisponível',
      empty({
        title: 'Este produto não aceita chamado simulado.',
        text: 'Cadastre um produto para ensaiar o processo.',
      }),
    )
  )
}

/** Simular chamado. */
export function simulate(props: Props) {
  const { space, params, center } = props
  if (!space.product) return unavailable()
  const samples = readSamples(space.product.repositories)
  const asked = params.get('sample')
  const index = asked && samples.items[Number(asked)] ? Number(asked) : -1
  const sample = samples.items[index]
  const draft = draftOf(space, sample, center?.notice(params.get('notice'))?.values)
  return (
    back() +
    pageHeader({
      title: 'Simular a chegada de um chamado',
      subtitle: 'Entra na fila como se tivesse chegado e segue o processo completo',
    }) +
    split(
      scenarios(samples, index) +
        panel('O chamado', arrivalForm(props, draft, sample?.tests ?? [])),
      next(),
    )
  )
}
