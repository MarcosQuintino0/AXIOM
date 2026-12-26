/** What the temporary copy of a performance analysis requires. The panel verifies none of it. */
import {
  empty,
  entry,
  href,
  icon,
  linkButton,
  pageHeader,
  panel,
  statement,
  textLink,
} from '../design/components.js'
import {
  copyEditingAllowed,
  type IsolationCondition,
  isolationConditions,
  provenByPanel,
} from '../policy.js'
import type { Props } from './props.js'
import { mark } from './setup-parts.js'

const requirements: Record<IsolationCondition, readonly [string, string]> = {
  original: ['Original protegido', 'O ambiente do agente não pode escrever no repositório.'],
  copy: [
    'Cópia sem Git nem credenciais',
    'A cópia não pode ter a pasta .git, remotos ou credenciais.',
  ],
  actions: ['Ações restritas', 'Só leitura e edição controlada, sem terminal nem comandos Git.'],
  network: ['Rede limitada ao laboratório', 'A cópia não pode alcançar serviços externos.'],
}

function condition(id: IsolationCondition) {
  const [title, detail] = requirements[id]
  const state = provenByPanel.has(id)
    ? mark('idle', 'check', 'Comprovada')
    : mark('warn', 'clock', 'Não comprovada')
  return entry({ title, detail, asideHtml: state })
}

function conditions() {
  const count = `<span class="repo-count">${provenByPanel.size} de ${isolationConditions.length} comprovadas</span>`
  return panel(
    'Condições para iniciar',
    `<div>${isolationConditions.map(condition).join('')}</div>`,
    count,
  )
}

const blocked = () =>
  statement(
    'warn',
    'lock',
    'O laboratório não pode iniciar',
    'Este painel não verifica nem executa o laboratório. Sem prova de todas as condições, a regra é negar a edição da cópia.',
  )

function overview(name: string | undefined) {
  const back = name
    ? { href: href('permissions', { name }), label: 'Voltar às permissões' }
    : { href: href('repos'), label: 'Todos os repositórios' }
  return (
    pageHeader({
      title: 'Isolamento da cópia',
      subtitle: name ? `${name} · Laboratório de performance` : 'Laboratório de performance',
      actionsHtml: textLink({ ...back, icon: 'back' }),
    }) +
    (copyEditingAllowed(provenByPanel) ? '' : blocked()) +
    conditions() +
    `<p class="repo-note">${icon('lock')}Commit e push continuam proibidos para os agentes, mesmo depois da comprovação.</p>`
  )
}

function notApplicable() {
  return (
    pageHeader({ title: 'Isolamento da cópia' }) +
    panel(
      'Isolamento não se aplica',
      empty({
        title: 'Repositório sem cópia de performance.',
        text: 'Só o código do produto tem cópia de performance. Este repositório é de testes ou não foi encontrado.',
        icon: 'branch',
        actionHtml: linkButton({ href: href('repos'), label: 'Ver repositórios' }),
      }),
    )
  )
}

/** Isolamento da cópia, in general or for one repository with product code. */
export const isolation = (props: Props): string => {
  const name = props.params.get('name')
  if (name === null) return overview(undefined)
  const repository = props.space.product?.repositories.find(
    (item) => item.name === name && item.role === 'product',
  )
  return repository ? overview(repository.name) : notApplicable()
}
