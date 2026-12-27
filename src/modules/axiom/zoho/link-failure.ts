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
