/** The rules for agents, as they are shown on the page of one repository. */
import {
  entry,
  esc,
  href,
  icon,
  type IconName,
  panel,
  statement,
  table,
  textLink,
} from '../design/components.js'
import { type AgentRule, agentRules, provenByPanel } from '../policy.js'
import type { Role } from '../products.js'
import { mark } from './setup-parts.js'

const environments: Record<AgentRule['environment'], readonly [IconName, string]> = {
  original: ['branch', 'Repositório original'],
  'performance-copy': ['flask', 'Cópia temporária de performance'],
  'qa-area': ['term', 'Área de QA separada'],
}

const limited = (text: string, detail = '') =>
  `<span class="repo-limited">${text}</span>${detail && `<small>${detail}</small>`}`

const edits: Record<AgentRule['edit'], string> = {
  forbidden: mark('idle', 'lock', 'Proibida'),
  'until-isolated': limited('Só performance', 'Negada até comprovar o isolamento'),
  'performance-only': limited('Só performance'),
  'automation-only': limited('Só automação'),
}

const columns = [
  { label: 'Ambiente' },
  { label: 'Edição de arquivos' },
  { label: 'Commit' },
  { label: 'Push' },
]

function cells({ environment, edit }: AgentRule) {
  const [symbol, label] = environments[environment]
  const forbidden = mark('idle', 'lock', 'Proibido')
  return [
    `<span class="repo-env">${icon(symbol)}${esc(label)}</span>`,
    edits[edit],
    forbidden,
    forbidden,
  ]
}

function rulesPanel(rules: AgentRule[]) {
  return panel(
    'Regras para os agentes',
    table({ label: 'Regras para os agentes', columns, rowsHtml: rules.map(cells) }) +
      '<p>É uma regra da AXIOM, não uma trava técnica: não impede outro programa. A IA aberta pela AXIOM não tem ferramentas para editar. Em uma IA aberta em outro programa, a AXIOM não controla a edição de arquivos.</p>',
  )
}

const limit = (symbol: IconName, title: string, detail: string) =>
  entry({ title, detail, leadHtml: icon(symbol) })

const automationLimits = () =>
  statement(
    'run',
    'term',
    'A automação trabalha em uma pasta separada',
    'Só os arquivos de teste dessa área podem mudar. O repositório original continua só para leitura.',
  ) +
  panel(
    'Limites da automação',
    `<div>${limit('doc', 'Gerar testes e relatórios', 'O agente entrega uma proposta para revisão humana.')}${limit('shield', 'Publicação proibida', 'O agente não pode versionar arquivos nem enviar alterações.')}</div>`,
  )

const copyProtection = (name: string) =>
  panel(
    'Proteção da cópia',
    `<div>${limit('shield', 'Edição limitada à cópia', 'Só a área temporária poderá receber mudança.')}${limit('lock', 'Commit e push sempre proibidos', 'O agente não deve receber terminal, acesso ao Git, credenciais nem conexão com o repositório.')}</div>`,
    textLink({ href: href('isolation', { name }), label: 'Ver verificação', icon: 'arrow' }),
  )

const blockedCopy = () =>
  statement(
    'warn',
    'warn',
    'Edição da cópia negada até comprovar o isolamento',
    'É uma regra para os agentes. Todas as condições precisam de prova antes da edição, e este painel não comprova nenhuma.',
  )

/** The table of rules and what completes it for this role. */
export function repositoryRules(name: string, role: Role) {
  const rules = agentRules(role, provenByPanel)
  if (role === 'tests') return rulesPanel(rules) + automationLimits()
  const blocked = rules.some((rule) => rule.edit === 'until-isolated') ? blockedCopy() : ''
  return rulesPanel(rules) + blocked + copyProtection(name)
}
