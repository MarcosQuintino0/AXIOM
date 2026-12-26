import {
  choices,
  empty,
  esc,
  facts,
  form,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  stack,
  textLink,
} from '../design/components.js'
import type { Guard } from '../guard.js'
import { automations } from '../health.js'
import type { Product, Repository } from '../products.js'
import type { Props } from './props.js'
import { repositoryRules } from './repo-rules.js'
import { hidden, typed } from './setup-parts.js'
import { folderValue, hosts, profileHost, roles } from './setup-repos.js'

const allLink = () =>
  textLink({ href: href('repos'), label: 'Todos os repositórios', icon: 'back' })

const reading = {
  github: 'Pelo acesso do GitHub CLI deste computador. A AXIOM não grava nada no GitHub.',
  gitlab: 'Pelo token de leitura do GitLab. A AXIOM não grava nada no GitLab.',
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
  `<div>${linkButton({ href: href('repo-new', { edit: name }), label })}</div>`

/** Without a reading of the folder there is no form: the current state is unknown. */
function lockState(props: Props, repository: Repository) {
  const { name, folder } = repository
  if (!folder)
    return empty({
      title: 'Sem pasta local.',
      text: 'A trava fica na configuração do Git de uma pasta. Informe a pasta deste repositório. Sem pasta, proteja o repositório nas regras do próprio serviço.',
      icon: 'branch',
      actionHtml: folderLink(name, 'Informar a pasta'),
    })
  const guard = props.space.guards.get(name)
  if (typeof guard === 'object') return guardForm(props, repository, guard)
  return stack(
    notice('warn', guard ?? 'Sem leitura desta pasta.', { lead: 'Não foi possível ler a trava.' }),
    folderLink(name, 'Conferir a pasta'),
  )
}

const effects = [
  'A trava fica na configuração do Git desta pasta.',
  'Ela vale para a IA e também para você.',
  'Pull que só avança e troca de branch continuam funcionando.',
  'Para liberar, volte a esta tela.',
  'Os hooks do repositório, como o husky, continuam rodando.',
]

const explanation = () =>
  stack(
    '<h3>Como a trava funciona</h3>',
    `<ul>${effects.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`,
    '<p>Ela barra os comandos de commit e push, mesmo com --no-verify. Quem consegue rodar qualquer comando neste computador pode desfazer a configuração, usar outra cópia ou o site do serviço.</p>',
    '<p>A AXIOM lê o estado real de novo cada vez que esta página abre.</p>',
  )

const locks = (bodyHtml: string) => panel('Trava no Git deste clone', bodyHtml)

function registration({ name, role, host, folder }: Repository) {
  return panel(
    'Cadastro',
    stack(
      facts([
        { name: 'Serviço', value: hosts[host] },
        { name: 'Papel', value: roles[role] },
        { name: 'Pasta local', valueHtml: folderValue(folder) },
      ]),
      `<p>${esc(reading[host])}</p>`,
      folderLink(name, 'Alterar cadastro'),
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

const header = (title: string, subtitle: string) =>
  pageHeader({ title, subtitle, actionsHtml: allLink() })

function detail(props: Props, product: Product, repository: Repository) {
  const { name, role, host } = repository
  return (
    header(name, `${roles[role]} · ${hosts[host]} · ${product.name}`) +
    repositoryRules(name, role) +
    locks(stack(lockState(props, repository), explanation())) +
    registration(repository) +
    removal(props, repository)
  )
}

/** A project of the profile: there is no clone to lock and nothing to change. */
function profileDetail({ space }: Props, name: string) {
  const host = hosts[profileHost(space, name)]
  return (
    header(name, `${roles.tests} · ${host} · ${space.profile.product}`) +
    repositoryRules(name, 'tests') +
    locks('<p>Sem clone neste computador: não há trava para ler.</p>') +
    panel(
      'Cadastro',
      stack(
        facts([
          { name: 'Serviço', value: host },
          { name: 'Papel', value: roles.tests },
        ]),
        '<p>Este projeto vem do perfil. O painel não o altera.</p>',
      ),
    )
  )
}

function missing(props: Props) {
  const text = props.space.product
    ? 'Ele não está neste produto. Escolha um na lista de repositórios.'
    : 'Ele não está no perfil. Escolha um na lista de repositórios.'
  return (
    pageHeader({ title: 'Permissões', actionsHtml: allLink() }) +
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
  const { product } = props.space
  if (!product) {
    const project = automations(props.space).find((item) => item.project === name)?.project
    return project ? profileDetail(props, project) : missing(props)
  }
  const repository = product.repositories.find((item) => item.name === name)
  return repository ? detail(props, product, repository) : missing(props)
}
