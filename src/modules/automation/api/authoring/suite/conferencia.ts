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

const etapas: readonly unknown[] = ['request', 'api', 'persistence']
const fases: readonly unknown[] = ['transport', 'readback']

// Rótulo publicado para um campo que deve estar ausente.
const rotuloAusente = (caminho: string) => caminho + ' (presente)'

function segmentos(caminho: string) {
  // Um rótulo inválido não entra na mensagem: pode ser enorme ou ter várias linhas.
  if (!captureLabel(caminho))
    throw new Error('Erro de autoria: Caminho de campo inválido (não é um rótulo aceito)')
  const partes = caminho.split('.')
  if (partes.some((parte) => proibidos.has(parte)))
    throw new Error('Caminho de campo inválido: ' + JSON.stringify(caminho))
  return partes
}

function descer(corpo: unknown, partes: readonly string[]) {
  let atual = corpo
  for (const parte of partes) {
    if (typeof atual !== 'object' || atual === null || !Object.hasOwn(atual, parte))
      return undefined
    atual = Reflect.get(atual, parte)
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

function corpoPendente(corpo: unknown) {
  return (
    typeof corpo === 'object' &&
    corpo !== null &&
    'then' in corpo &&
    typeof corpo.then === 'function'
  )
}

function objetoSimples(valor: unknown): valor is object {
  if (typeof valor !== 'object' || valor === null) return false
  const prototipo: unknown = Object.getPrototypeOf(valor)
  return prototipo === Object.prototype || prototipo === null
}

// Devolve `undefined` quando o corpo não permite afirmar se o campo está presente.
function presenca(corpo: unknown, caminho: string) {
  const partes = segmentos(caminho)
  const ultima = partes.pop()
  if (!ultima) return undefined
  const pai = descer(corpo, partes)
  if (Array.isArray(pai) && !/^(?:0|[1-9]\d*|length)$/u.test(ultima)) return undefined
  if (!Array.isArray(pai) && !objetoSimples(pai)) return undefined
  return Object.hasOwn(pai, ultima)
}

type Declaracao = Omit<Conferencia, 'corpo'>

function recusar(conferencia: Declaracao, motivo: string, caminho?: string): never {
  const onde = `critério "${conferencia.criterio}", alvo "${conferencia.alvo}"`
  const campo = caminho === undefined ? '' : `, caminho "${caminho}"`
  throw new Error(`Erro de autoria na conferência (${onde}${campo}): ${motivo}`)
}

// Vem antes das demais regras, cujas mensagens citam o critério e o alvo.
function validarRotulos({ criterio, alvo, etapa, entidade }: Declaracao) {
  const falhar = (motivo: string): never => {
    throw new Error('Erro de autoria na conferência: ' + motivo)
  }
  const rotulo = 'deve ter de 1 a 500 caracteres, sem espaço nas bordas, tab ou quebra de linha'
  if (!captureLabel(criterio)) falhar('"criterio" ' + rotulo)
  if (!captureLabel(alvo)) falhar('"alvo" ' + rotulo)
  if (!etapas.includes(etapa)) falhar('"etapa" deve ser request, api ou persistence')
  if (entidade && !captureLabel(entidade.apelido)) falhar('"entidade.apelido" ' + rotulo)
}

function validarCaminhos(conferencia: Declaracao, caminhos: readonly string[]) {
  for (const [posicao, caminho] of caminhos.entries()) {
    segmentos(caminho)
    if (caminhos.indexOf(caminho) !== posicao) recusar(conferencia, 'caminho repetido', caminho)
    if (caminho === conferencia.entidade?.campo)
      recusar(
        conferencia,
        'o campo do ID da entidade já é conferido e não pode ser comparado',
        caminho,
      )
  }
}

function validar(conferencia: Declaracao) {
  validarRotulos(conferencia)
  const { campos, ausentes = [], entidade } = conferencia
  if (!objetoSimples(campos))
    recusar(conferencia, '"campos" deve ser um objeto simples de caminho e valor')
  const esperados = Object.entries(campos)
  const caminhos = [...esperados.map(([caminho]) => caminho), ...ausentes]
  if (caminhos.length === 0)
    recusar(conferencia, 'informe ao menos um item em "campos" ou "ausentes"')
  validarCaminhos(conferencia, caminhos)
  if (ausentes.some((caminho) => !captureLabel(rotuloAusente(caminho))))
    recusar(conferencia, 'caminho em "ausentes" longo demais para o rótulo publicado')
  for (const [caminho, esperado] of esperados)
    if (!scalar(esperado))
      recusar(
        conferencia,
        'o esperado deve ser texto, número finito (sem -0), booleano ou null',
        caminho,
      )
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
  if (corpoPendente(corpo))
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
  for (const caminho of ausentes) comparar(rotuloAusente(caminho), presenca(corpo, caminho), false)
  return [...Object.keys(campos), ...ausentes]
}

/**
 * Executa `ler` dentro da fase e compara somente depois de a fase terminar.
 * Erros de autoria são recusados antes da operação. Devolve o corpo lido.
 */
export async function lerEConferir(captura: Captura, leitura: Leitura): Promise<unknown> {
  const { fase, ler, ...conferencia } = leitura
  validar(conferencia)
  if (!fases.includes(fase)) recusar(conferencia, '"fase" deve ser transport ou readback')
  const corpo = await captura.phase(fase, ler)
  conferirCampos(captura, { ...conferencia, corpo })
  return corpo
}
