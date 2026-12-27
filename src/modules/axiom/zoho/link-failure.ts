/**
 * What a failure says about the stored link. `unverified` is temporary, `error` needs a new link and
 * `untouched` says nothing about it.
 */
type Effect = 'unverified' | 'error' | 'untouched'

/** A failure whose text is fixed here. It never carries a cause, a response or a credential. */
export class LinkFailure extends Error {
  constructor(
    message: string,
    readonly effect: Effect,
  ) {
    super(message)
  }
}

const reasons = {
  invalidInput: [
    'untouched',
    'Preencha o Client ID, o Client Secret e o código gerado no Zoho, sem espaços no meio.',
  ],
  missing: ['untouched', 'Este produto ainda não está conectado ao Zoho Sprints.'],
  cancelled: ['untouched', 'A operação foi interrompida porque a conexão foi desfeita.'],
  code: [
    'error',
    'O código do Zoho expirou, já foi usado ou não pertence a este Client ID. Gere um novo código.',
  ],
  client: [
    'error',
    'O Zoho não reconheceu o Client ID ou o Client Secret. Confira os dois e conecte novamente.',
  ],
  noRenewal: [
    'error',
    'O Zoho não liberou a renovação do acesso. Gere um novo código no Self Client e conecte novamente.',
  ],
  revoked: [
    'error',
    'O Zoho não aceita mais esta conexão. Desfaça e conecte novamente com um novo código.',
  ],
  scope: [
    'error',
    'A conexão não tem permissão para consultar as equipes do Zoho Sprints. Gere um código com os escopos do guia.',
  ],
  readScope: [
    'untouched',
    'A conexão não tem permissão para ler projetos e chamados. Desconecte, gere um código com todas as permissões indicadas e conecte de novo.',
  ],
  notFound: [
    'untouched',
    'O Zoho não encontrou este registro. Ele pode ter sido movido ou apagado.',
  ],
  readRefused: ['untouched', 'O Zoho recusou esta leitura.'],
  noTeams: ['untouched', 'O Zoho não informou nenhuma equipe para esta conta.'],
  noProjects: ['untouched', 'O Zoho não informou nenhum projeto nesta equipe.'],
  itemNumber: ['untouched', 'Escreva o número de um chamado do quadro, como 128 ou I128.'],
  itemOutside: [
    'untouched',
    'Não encontrei esse chamado em um quadro deste projeto. Use o número de um chamado que esteja no quadro.',
  ],
  sameColumn: ['untouched', 'Escolha duas colunas diferentes.'],
  workspace: [
    'untouched',
    'Copie só o nome que aparece no endereço do Zoho depois de /workspace/, ou deixe em branco.',
  ],
  boardSave: ['untouched', 'Não foi possível guardar a Fila de QA neste computador.'],
  boardRead: [
    'untouched',
    'A configuração da Fila de QA guardada neste computador está ilegível. Configure de novo.',
  ],
  boardClear: ['untouched', 'Não foi possível remover a configuração da Fila de QA.'],
  refused: ['error', 'O Zoho recusou o acesso. Confira os dados do guia e conecte novamente.'],
  limited: [
    'unverified',
    'O Zoho limitou as consultas por excesso de pedidos. Aguarde alguns minutos.',
  ],
  unavailable: [
    'unverified',
    'Não foi possível falar com o Zoho agora. Confira a internet e tente mais tarde.',
  ],
  unrecognized: ['unverified', 'O Zoho respondeu de um jeito que a AXIOM não reconhece.'],
  vaultRead: ['error', 'Não foi possível ler a conexão guardada neste computador.'],
  vaultSave: ['untouched', 'Não foi possível guardar a conexão neste computador.'],
  vaultClear: ['error', 'Não foi possível remover a conexão guardada neste computador.'],
  unexpected: ['unverified', 'Não foi possível concluir a operação com o Zoho Sprints.'],
} as const satisfies Record<string, readonly [Effect, string]>

/** Creates a known failure. The original error is dropped on purpose. */
export function failure(reason: keyof typeof reasons): LinkFailure {
  const [effect, message] = reasons[reason]
  return new LinkFailure(message, effect)
}

/** Replaces anything that this module did not write with a fixed message. */
export function safeFailure(error: unknown): LinkFailure {
  return error instanceof LinkFailure ? error : failure('unexpected')
}
