import type { Commit, Manifest, QuestionSpec, RoleKind, Rule } from './model.js'

const api = 'API de pagamentos'
const web = 'Aplicação web'

const commits = new Map<string, Commit[]>([
  [
    '4.18.2',
    [
      {
        sha: 'a81f293',
        repository: api,
        module: 'Pagamento',
        summary: 'Adicionou nova tentativa em caso de demora na confirmação.',
        hazard: 'retry',
      },
      {
        sha: 'c37d281',
        repository: web,
        module: 'Cancelamento',
        summary: 'Mudou a mensagem após a solicitação de cancelamento.',
      },
    ],
  ],
  [
    '4.18.3',
    [
      {
        sha: 'e4b9d02',
        repository: api,
        module: 'Pagamento',
        summary: 'Reserva o pagamento antes da confirmação e aceita uma única solicitação.',
      },
      {
        sha: 'f17a6c5',
        repository: web,
        module: 'Cancelamento',
        summary: 'Ajustou o texto do botão de cancelamento.',
      },
    ],
  ],
])

/** Commits of a version. An unknown version has none. */
export function manifest(version: string): Manifest {
  return { version, commits: (commits.get(version) ?? []).map((commit) => ({ ...commit })) }
}

const approved = (id: string, title: string, text: string, source = 'Manual do produto'): Rule => ({
  id,
  title,
  text,
  state: 'approved',
  source,
})
const divergent = (id: string, title: string, text: string): Rule => ({
  ...approved(id, title, text),
  state: 'divergent',
})

const finance = 'Manual financeiro'
const balance = approved(
  'FIN-024',
  'Saldo',
  'O saldo deve refletir o estorno efetivamente confirmado.',
  finance,
)

const ruleBook = new Map<string, Rule[]>([
  [
    '4521',
    [
      approved(
        'FIN-018',
        'Estorno integral',
        'Cada pagamento admite uma única solicitação de estorno integral.',
        finance,
      ),
      balance,
      approved(
        'FIN-031',
        'Histórico',
        'O histórico deve registrar o cancelamento e a solicitação de estorno.',
        finance,
      ),
      divergent(
        'FIN-047',
        'Prazo em divergência',
        'O chamado e o manual usam prazos diferentes para o crédito.',
      ),
    ],
  ],
  [
    '4522',
    [approved('REL-010', 'Período', 'O filtro inclui as vendas da data inicial e da data final.')],
  ],
  ['4523', [approved('EXT-003', 'Extrato', 'O total do extrato soma pagamentos e créditos.')]],
  [
    '4524',
    [approved('MSG-005', 'Aviso de estorno', 'O histórico informa o estorno pedido e o valor.')],
  ],
  ['4525', [approved('FIN-025', 'Edição', 'Editar a observação não muda o saldo da venda.')]],
  [
    '4526',
    [
      divergent(
        'CAD-012',
        'Formato do ramal',
        'O chamado e o manual de cadastro tratam o ramal de formas diferentes.',
      ),
    ],
  ],
  [
    '4527',
    [
      approved(
        'BUS-001',
        'Busca pelo texto',
        'A busca encontra o pedido pelo texto da observação.',
      ),
      approved('BUS-002', 'Letras', 'A busca ignora a diferença entre maiúsculas e minúsculas.'),
    ],
  ],
  ['4528', [approved('DOC-004', 'Comprovante', 'Um pedido de envio gera um único comprovante.')]],
  ['4529', [approved('PAR-002', 'Parcelas', 'As parcelas seguem a ordem e somam o valor total.')]],
  ['4530', [approved('OBS-001', 'Observação', 'A observação é guardada como foi digitada.')]],
])

/** Rules consulted for a ticket. */
export const rules = (ticket: string): Rule[] =>
  (ruleBook.get(ticket) ?? []).map((rule) => ({ ...rule }))

const questions = new Map<string, QuestionSpec>([
  [
    '4521',
    {
      id: 'prazo',
      caseId: 'CT-05',
      title: 'Qual prazo vale para o crédito no cartão?',
      sources: [
        { name: 'Chamado do Zoho', text: 'Estornar imediatamente após cancelar a venda.' },
        {
          name: 'Manual financeiro · FIN-047',
          text: 'A confirmação do crédito pode levar até 24 horas.',
        },
      ],
      decision:
        'Nesta missão, usar o limite de 24 horas do manual. Isso não altera o Knowledge Core.',
    },
  ],
  [
    '4526',
    {
      id: 'ramal',
      caseId: 'CT-01',
      title: 'Como o ramal deve ser guardado?',
      sources: [
        { name: 'Chamado do Zoho', text: 'Anotar o ramal junto do telefone na observação.' },
        { name: 'Manual de cadastro · CAD-012', text: 'O ramal deve ficar em um campo próprio.' },
      ],
      decision:
        'Nesta missão, aceitar o ramal escrito na observação. Isso não altera o Knowledge Core.',
    },
  ],
])

/** Open question of a ticket, when two sources disagree. */
export const question = (ticket: string): QuestionSpec | undefined => questions.get(ticket)

const hypotheses = new Map([
  ['4521', 'a nova tentativa pode gerar mais de uma solicitação de estorno'],
  ['4522', 'as vendas das datas do limite podem ficar fora do filtro'],
  ['4523', 'o crédito do estorno pode faltar no total do extrato'],
  ['4524', 'o aviso pode omitir o valor do estorno'],
  ['4525', 'a edição da venda pode criar um lançamento indevido'],
  ['4526', 'o ramal pode se perder ao salvar o telefone'],
  ['4527', 'a busca pode diferenciar maiúsculas de minúsculas'],
  ['4528', 'o envio pode gerar mais de um comprovante ou nenhum'],
  ['4529', 'o resto da divisão pode sair da ordem das parcelas'],
  ['4530', 'os acentos podem ser alterados ao salvar'],
])
const advice: Record<RoleKind, string> = {
  coordinator: 'Sugestão: começar pelos cenários críticos, porque',
  executor: 'Hipótese a testar:',
  reviewer: 'Ponto para revisar com dados novos:',
}

/** Hypothesis of the simulated agent. It never says that something was executed. */
export const suggestion = (ticket: string, role: RoleKind): string =>
  `${advice[role]} ${hypotheses.get(ticket) ?? 'não há hipótese para este chamado'}.`

const releases = new Map([
  [
    '4521',
    'Corrigimos uma falha que podia gerar mais de uma solicitação de estorno quando a mesma venda era cancelada simultaneamente.',
  ],
])

/** Text of the release note of a ticket. */
export const releaseText = (ticket: string): string =>
  releases.get(ticket) ?? `Fizemos uma correção verificada no chamado #${ticket}.`
