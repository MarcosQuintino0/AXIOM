import {
  type Assertion,
  captureLabel,
  type Phase,
  type Scalar,
  scalar,
} from '../../capture/runner/api-capture-model.js'

/** O que a suíte usa da captura oficial. */
export interface Captura {
  bindEntity(apelido: string, id: unknown): void
  equal(comparacao: Assertion): void
  phase<T>(fase: Phase, acao: () => Promise<T>): PromiseLike<T>
}

/** Entidade que todas as comparações devem observar. */
export interface Entidade {
  apelido: string
  /** Caminho do ID no corpo. */
  campo: string
}

/** Campos de um mesmo corpo conferidos para um critério e um alvo. */
export interface Conferencia {
  criterio: string
  etapa: Assertion['subject']['stage']
  alvo: string
  corpo: unknown
  campos: Readonly<Record<string, Scalar>>
  ausentes?: readonly string[]
  entidade?: Entidade
}

/** Conferência cujo corpo vem de uma operação executada dentro de uma fase. */
export type Leitura = Omit<Conferencia, 'corpo'> & {
  fase: 'transport' | 'readback'
  ler: () => Promise<unknown>
}

const proibidos = new Set(['', '__proto__', 'constructor', 'prototype'])

function segmentos(caminho: string) {
  const partes = caminho.split('.')
  if (!captureLabel(caminho) || partes.some((parte) => proibidos.has(parte)))
    throw new Error('Caminho de campo inválido: ' + JSON.stringify(caminho))
  return partes
}

function descer(corpo: unknown, partes: readonly string[]) {
  let atual = corpo
  for (const parte of partes) {
    if (typeof atual !== 'object' || atual === null || !Object.hasOwn(atual, parte))
      return undefined
    atual = (atual as Record<string, unknown>)[parte]
  }
  return atual
}

/**
 * Lê um campo por caminho com pontos (`itens.0.preco`, `itens.length`), considerando
 * somente propriedades próprias. Devolve `undefined` quando o campo não existe.
 */
export function lerCampo(corpo: unknown, caminho: string): unknown {
  return descer(corpo, segmentos(caminho))
}

function objetoSimples(valor: unknown): valor is object {
  if (typeof valor !== 'object' || valor === null) return false
  const prototipo: unknown = Object.getPrototypeOf(valor)
  return prototipo === Object.prototype || prototipo === null
}

// Devolve `undefined` quando o corpo não permite afirmar se o campo está presente.
function presenca(corpo: unknown, caminho: string) {
  const partes = segmentos(caminho)
  const ultima = partes.pop() as string
  const pai = descer(corpo, partes)
  if (Array.isArray(pai) && !/^(?:0|[1-9]\d*|length)$/u.test(ultima)) return undefined
  if (!Array.isArray(pai) && !objetoSimples(pai)) return undefined
  return Object.hasOwn(pai, ultima)
}

function validar(conferencia: Omit<Conferencia, 'corpo'>) {
  const { criterio, alvo, campos, ausentes = [], entidade } = conferencia
  const falhar = (motivo: string, caminho?: string): never => {
    const onde = `critério "${criterio}", alvo "${alvo}"`
    const campo = caminho === undefined ? '' : `, caminho "${caminho}"`
    throw new Error(`Erro de autoria na conferência (${onde}${campo}): ${motivo}`)
  }
  if (!objetoSimples(campos)) falhar('"campos" deve ser um objeto simples de caminho e valor')
  const esperados = Object.entries(campos)
  const caminhos = [...esperados.map(([caminho]) => caminho), ...ausentes]
  if (caminhos.length === 0) falhar('informe ao menos um item em "campos" ou "ausentes"')
  for (const [caminho, esperado] of esperados)
    if (!scalar(esperado))
      falhar('o esperado deve ser texto, número finito (sem -0), booleano ou null', caminho)
  for (const [posicao, caminho] of caminhos.entries()) {
    segmentos(caminho)
    if (caminhos.indexOf(caminho) !== posicao) falhar('caminho repetido', caminho)
    if (caminho === entidade?.campo)
      falhar('o campo do ID da entidade já é conferido e não pode ser comparado', caminho)
  }
  if (entidade) segmentos(entidade.campo)
}

/**
 * Compara vários campos de um corpo, na ordem declarada, gerando uma leitura na
 * captura para cada um. A primeira divergência interrompe. Um campo em `ausentes`
 * só passa quando o objeto ou a lista que o conteria existe e não o possui.
 * Devolve os caminhos conferidos.
 */
export function conferirCampos(captura: Captura, conferencia: Conferencia): readonly string[] {
  validar(conferencia)
  const { criterio, etapa, alvo, corpo, campos, ausentes = [], entidade } = conferencia
  if (typeof (corpo as PromiseLike<unknown> | null | undefined)?.then === 'function')
    throw new Error(
      `Erro de autoria na conferência (critério "${criterio}", alvo "${alvo}"): ` +
        'aguarde o corpo com await antes de conferir',
    )
  const comparar = (campo: string, actual: unknown, expected: Scalar) =>
    captura.equal({
      criterion: criterio,
      subject: { stage: etapa, target: alvo, field: campo },
      actual,
      expected,
      ...(entidade && {
        entity: {
          alias: entidade.apelido,
          field: entidade.campo,
          actual: lerCampo(corpo, entidade.campo),
        },
      }),
    })
  for (const [caminho, esperado] of Object.entries(campos))
    comparar(caminho, lerCampo(corpo, caminho), esperado)
  for (const caminho of ausentes) comparar(caminho + ' (presente)', presenca(corpo, caminho), false)
  return [...Object.keys(campos), ...ausentes]
}

/**
 * Executa `ler` dentro da fase e compara somente depois de a fase terminar.
 * Erros de autoria são recusados antes da operação. Devolve o corpo lido.
 */
export async function lerEConferir(captura: Captura, leitura: Leitura): Promise<unknown> {
  const { fase, ler, ...conferencia } = leitura
  validar(conferencia)
  const corpo = await captura.phase(fase, ler)
  conferirCampos(captura, { ...conferencia, corpo })
  return corpo
}
