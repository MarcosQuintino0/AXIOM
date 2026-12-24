import {
  choices,
  empty,
  entry,
  esc,
  form,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  split,
  stack,
  textLink,
} from '../design/components.js'
import type { Guard } from '../guard.js'
import type { Repository } from '../products.js'
import type { Props } from './props.js'
import { hidden, mark, typed } from './setup-parts.js'
import { hosts, roles } from './setup-repos.js'

const back = () =>
  `<div>${textLink({ href: href('repos'), label: 'Repositórios', icon: 'back' })}</div>`

const reading = {
  github: 'Pelo acesso do GitHub CLI deste computador. A AXIOM não grava nada no GitHub.',
  gitlab: 'Pelo token de leitura do GitLab. A AXIOM não grava nada no GitLab.',
}

function fixedRows({ host }: Repository) {
  return panel(
    'O que a AXIOM pode fazer',
    `<div>${entry({
      title: 'Ler',
      detail: reading[host],
      asideHtml: mark('idle', 'check', 'Sempre, só leitura'),
    })}${entry({
      title: 'Editar arquivos',
      detail:
        'A IA aberta pela AXIOM não tem ferramentas para editar. Em uma IA aberta em outro programa, a AXIOM não controla a edição de arquivos.',
      asideHtml: mark('idle', 'dash', 'Sem trava de edição'),
    })}</div>`,
  )
}

const lockChoices = (subject: string) => [
  { value: 'blocked', title: 'Bloquear', text: `O Git desta pasta recusa o ${subject}.` },
  { value: 'allowed', title: 'Permitir', text: `O ${subject} funciona como sempre.` },
]

function guardForm(props: Props, repository: Repository, guard: Guard) {
  const values = typed(props, 'guard')
  const choice = (name: keyof Guard, legend: string) =>
    choices({
      name,
      legend,
      options: lockChoices(name),
      selected: values?.get(name) ?? guard[name],
    })
  return form({
    csrf: props.key,
    id: '',
    op: 'guard',
    label: 'Aplicar permissões',
    kind: 'primary',
    bodyHtml: hidden('name', repository.name) + choice('commit', 'Commit') + choice('push', 'Push'),
  })
}

const folderLink = (name: string, label: string) =>
  `<div>${linkButton({ href: href('repos', { edit: name }), label })}</div>`

/** Without a reading of the folder there is no form: the current state is unknown. */
function locks(props: Props, repository: Repository) {
  const { name, folder } = repository
  if (!folder)
    return panel(
      'Commit e push',
      empty({
        title: 'Sem pasta local.',
        text: 'A trava fica na configuração do Git de uma pasta. Informe a pasta deste repositório. Sem pasta, proteja o repositório nas regras do próprio serviço.',
        icon: 'branch',
        actionHtml: folderLink(name, 'Informar a pasta'),
      }),
    )
  const guard = props.space.guards.get(name)
  if (typeof guard === 'object') return panel('Commit e push', guardForm(props, repository, guard))
  return panel(
    'Commit e push',
    stack(
      notice('warn', guard ?? 'Sem leitura desta pasta.', {
        lead: 'Não foi possível ler a trava.',
      }),
      folderLink(name, 'Conferir a pasta'),
    ),
  )
}

const effects = [
  'A trava fica na configuração do Git desta pasta.',
  'Ela vale para a IA e também para você.',
  'Pull que só avança e troca de branch continuam funcionando.',
  'Para liberar, volte a esta tela.',
  'Os hooks do repositório, como o husky, continuam rodando.',
]

function explanation() {
  return panel(
    'Como a trava funciona',
    stack(
      `<ul>${effects.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`,
      '<p>Ela barra os comandos de commit e push, mesmo com --no-verify. Quem consegue rodar qualquer comando neste computador pode desfazer a configuração, usar outra cópia ou o site do serviço.</p>',
      '<p>A AXIOM lê o estado real de novo cada vez que esta página abre.</p>',
    ),
  )
}

function removal(props: Props, { name }: Repository) {
  return panel(
    'Retirar repositório',
    stack(
      '<p>Retirar não apaga nada: nem a pasta, nem o repositório no serviço. A trava continua na pasta. Se quiser liberar, libere antes de retirar.</p>',
      form({
        csrf: props.key,
        id: '',
        op: 'repo-disconnect',
        label: 'Retirar repositório',
        kind: 'danger',
        bodyHtml: hidden('name', name),
      }),
    ),
  )
}

function missing(props: Props) {
  const text = props.space.product
    ? 'Ele não está neste produto. Escolha um na lista de repositórios.'
    : 'Este produto é só de leitura aqui. Cadastre um produto para usar a trava.'
  return (
    back() +
    pageHeader({ title: 'Permissões' }) +
    panel(
      'Repositório não encontrado',
      empty({
        title: 'Nada para mudar.',
        text,
        icon: 'branch',
        actionHtml: linkButton({ href: href('repos'), label: 'Ver repositórios' }),
      }),
    )
  )
}

/** Permissões. */
export function permissions(props: Props) {
  const name = props.params.get('name')
  const repository = props.space.product?.repositories.find((item) => item.name === name)
  if (!repository) return missing(props)
  return (
    back() +
    pageHeader({
      title: repository.name,
      subtitle: `${roles[repository.role]} · ${hosts[repository.host]}`,
      actionsHtml: linkButton({
        href: href('repos', { edit: repository.name }),
        label: 'Alterar cadastro',
      }),
    }) +
    split(
      fixedRows(repository) + locks(props, repository) + removal(props, repository),
      explanation(),
    )
  )
}
