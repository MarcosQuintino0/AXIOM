import type { Commit, Impact, ImpactItem } from './model.js'

/** `to` depends on `from`. `hazardReason` applies when a commit brings a risky behaviour. */
interface Link {
  from: string
  to: string
  reason: string
  hazardReason?: string
}
const links: readonly Link[] = [
  {
    from: 'Cancelamento',
    to: 'Pagamento',
    reason: 'O cancelamento pede o estorno do pagamento.',
    hazardReason: 'A alteração passou a tentar o estorno de novo.',
  },
  {
    from: 'Pagamento',
    to: 'Saldo',
    reason: 'O estorno gera um crédito no saldo.',
    hazardReason: 'Duas tentativas podem devolver o dobro do valor.',
  },
  { from: 'Saldo', to: 'Conciliação', reason: 'A conciliação consome os lançamentos do saldo.' },
  { from: 'Relatórios', to: 'Fechamento', reason: 'O fechamento usa o filtro por data.' },
  { from: 'Extrato', to: 'Relatórios', reason: 'O relatório mostra o total do extrato.' },
  { from: 'Mensagem', to: 'Atendimento', reason: 'O atendimento lê o aviso ao cliente.' },
  { from: 'Cadastro', to: 'Pedidos', reason: 'O pedido mostra o contato cadastrado.' },
  { from: 'Busca', to: 'Pedidos', reason: 'Os pedidos são abertos pela busca.' },
  { from: 'Comprovante', to: 'Histórico', reason: 'O histórico registra o envio.' },
  { from: 'Parcelas', to: 'Extrato', reason: 'O extrato mostra as parcelas.' },
  { from: 'Observação', to: 'Busca', reason: 'A busca lê a observação.' },
]

/** Declared facts about a ticket. */
export interface Risk {
  modules: string[]
  valueAtRisk: boolean
  earlierFailure: boolean
  /** Area that the plan cannot test, and why. */
  outside?: { name: string; reason: string }
}
const risk = (modules: string[], valueAtRisk = false): Risk => ({
  modules,
  valueAtRisk,
  earlierFailure: false,
})

const risks = new Map<string, Risk>([
  [
    '4521',
    {
      modules: ['Cancelamento', 'Pagamento'],
      valueAtRisk: true,
      earlierFailure: true,
      outside: {
        name: 'Relatório mensal',
        reason: 'Não há massa suficiente para testar o fechamento.',
      },
    },
  ],
  ['4522', risk(['Relatórios'])],
  ['4523', risk(['Extrato', 'Saldo'], true)],
  ['4524', risk(['Mensagem'])],
  ['4525', risk(['Saldo'], true)],
  ['4526', risk(['Cadastro'])],
  ['4527', risk(['Busca'])],
  ['4528', risk(['Comprovante'])],
  ['4529', risk(['Parcelas'], true)],
  ['4530', risk(['Observação'])],
])

function itemsOf(facts: Risk, commits: Commit[]): ImpactItem[] {
  const touched = (link: Link) =>
    facts.modules.includes(link.from) || facts.modules.includes(link.to)
  const direct = links.filter(touched)
  const reached = new Set(direct.map((link) => link.to))
  const indirect = links.filter((link) => !touched(link) && reached.has(link.from))
  const retried = commits.some(
    (commit) => commit.hazard === 'retry' && facts.modules.includes(commit.module),
  )
  const item = (link: Link, reach: ImpactItem['reach']): ImpactItem => ({
    from: link.from,
    to: link.to,
    reason: (retried ? link.hazardReason : undefined) ?? link.reason,
    reach,
  })
  const outside: ImpactItem[] = facts.outside
    ? [{ from: facts.outside.name, to: '', reason: facts.outside.reason, reach: 'outside' }]
    : []
  return [
    ...direct.map((link) => item(link, 'direct')),
    ...indirect.map((link) => item(link, 'indirect')),
    ...outside,
  ]
}

function factorsOf(facts: Risk, items: ImpactItem[]): Impact['factors'] {
  const dependents = new Set(
    items.map((item) => item.to).filter((name) => name && !facts.modules.includes(name)),
  ).size
  const words = ['', 'Um módulo dependente', 'Dois módulos dependentes']
  const factors = [
    { label: 'Valor financeiro em risco', points: facts.valueAtRisk ? 4 : 0 },
    { label: words[dependents] ?? `${dependents} módulos dependentes`, points: dependents },
    { label: 'Falha de concorrência anterior', points: facts.earlierFailure ? 2 : 0 },
  ]
  return factors.filter((factor) => factor.points > 0)
}

/** Order the tests of a ticket from the commits, the module map and the declared facts. */
export function impactOf(ticket: string, commits: Commit[]): Impact {
  const facts = risks.get(ticket) ?? risk([])
  const items = itemsOf(facts, commits)
  const factors = factorsOf(facts, items)
  const total = factors.reduce((sum, factor) => sum + factor.points, 0)
  const score = Math.min(10, total)
  return { items, factors, score, priority: score >= 7 ? 'high' : 'normal' }
}
