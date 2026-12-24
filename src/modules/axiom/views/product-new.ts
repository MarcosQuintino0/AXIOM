import { form, href, pageHeader, panel, split, textField, textLink } from '../design/components.js'
import type { Props } from './props.js'
import { typed } from './setup-parts.js'

function fields(props: Props) {
  const values = typed(props, 'product-add')
  return (
    textField({
      name: 'name',
      label: 'Nome do produto',
      value: values?.get('name') ?? '',
      required: true,
    }) +
    textField({
      name: 'base',
      label: 'Endereço do laboratório (opcional)',
      value: values?.get('base') ?? '',
      help: 'Só um endereço deste computador, como http://127.0.0.1:9966.',
      mono: true,
    })
  )
}

const steps = [
  'Cadastre o nome do produto.',
  'Adicione os repositórios: o do código e os de testes.',
  'Em cada repositório, escolha se commit e push ficam bloqueados.',
]

/** Cadastrar produto. */
export function productNew(props: Props) {
  return (
    `<div>${textLink({ href: href('products'), label: 'Produtos', icon: 'back' })}</div>` +
    pageHeader({
      title: 'Cadastrar produto',
      subtitle: 'Ele começa sem chamados e sem histórico',
    }) +
    split(
      panel(
        'Dados do produto',
        form({
          csrf: props.key,
          id: '',
          op: 'product-add',
          label: 'Cadastrar produto',
          kind: 'primary',
          bodyHtml: fields(props),
        }),
      ),
      panel('Próximos passos', `<ol>${steps.map((text) => `<li>${text}</li>`).join('')}</ol>`),
    )
  )
}
