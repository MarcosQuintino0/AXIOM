/**
 * Prova o efeito de uma operação por releitura independente: um GET antes, a
 * operação e um GET novo depois. A resposta da própria operação nunca é usada
 * como prova do estado persistido.
 *
 * Consistência eventual fica fora do alcance: não há repetição nem espera. Se o
 * serviço grava de forma assíncrona, a releitura imediata pode divergir e o caso
 * precisa de outra estratégia, revisada por quem responde pela regra.
 */
import type { TestInfo } from 'playwright/test'

import { captureLabel, type Scalar } from '../../capture/runner/api-capture-model.js'
import { type Captura, conferirCampos, type Entidade } from './conferencia.js'

export interface Leitura {
  status: number
  corpo: unknown
}

export interface Estado {
  status: number
  campos?: Readonly<Record<string, Scalar>>
  ausentes?: readonly string[]
}

/** Outro registro que a operação não pode alterar. É relido e deve responder 200. */
export interface Vizinho {
  alvo: string
  ler: () => Promise<Leitura>
  campos: Readonly<Record<string, Scalar>>
  entidade?: Entidade
}

interface Operacao<T> {
  criterio: string
  alvo: string
  /** Obrigatória quando um corpo de sucesso é conferido. O apelido vem de `bindEntity`. */
  entidade?: Entidade
  /** Cada chamada precisa fazer um GET novo. */
  ler: () => Promise<Leitura>
  executar: () => Promise<T>
  vizinhos?: readonly Vizinho[]
}

export type Efeito<T> = Operacao<T> & { antes: Estado; depois: Estado }

export type Recusa<T> = Operacao<T> & {
  estado: Estado
  /**
   * Obrigatória: confere o status e o erro da recusa, depois que o estado foi
   * relido. O apoio exige a função, mas não consegue saber se ela de fato compara
   * status e erro: isso depende da revisão.
   */
  conferirResposta: (resposta: T) => void | Promise<void>
}

interface Ponto {
  criterio: string
  alvo: string
  entidade?: Entidade | undefined
  estado: Estado
}

const sucesso = (status: number) => status >= 200 && status < 300

function conferirEstado(captura: Captura, ponto: Ponto, leitura: Leitura) {
  const { criterio, alvo, entidade, estado } = ponto
  const { status, campos = {}, ausentes = [] } = estado
  captura.equal({
    criterion: criterio,
    subject: { stage: 'persistence', target: alvo, field: 'statusHttp' },
    actual: leitura.status,
    expected: status,
  })
  if (Object.keys(campos).length + ausentes.length === 0) return
  conferirCampos(captura, {
    criterio,
    etapa: 'persistence',
    alvo,
    corpo: leitura.corpo,
    campos,
    ausentes,
    ...(sucesso(status) && entidade && { entidade }),
  })
}

const ensaio: Captura = {
  bindEntity: () => undefined,
  equal: () => undefined,
  phase: (_fase, acao) => acao(),
}

// Recusa erros de autoria antes de qualquer leitura ou operação.
function validarPonto(ponto: Ponto) {
  const { alvo, entidade, estado } = ponto
  const comCampos = Object.keys(estado.campos ?? {}).length > 0
  if (sucesso(estado.status) && estado.status !== 204 && !comCampos)
    throw new Error(`Erro de autoria (alvo "${alvo}"): sucesso com corpo exige ao menos um campo`)
  if (sucesso(estado.status) && (comCampos || estado.ausentes?.length) && !entidade)
    throw new Error(`Erro de autoria (alvo "${alvo}"): informe a entidade do corpo conferido`)
  conferirEstado(ensaio, ponto, { status: estado.status, corpo: {} })
}

const pontoDoVizinho = (criterio: string, vizinho: Vizinho): Ponto => ({
  criterio,
  alvo: vizinho.alvo,
  entidade: vizinho.entidade,
  estado: { status: 200, campos: vizinho.campos },
})

function validar<T>(efeito: Efeito<T>) {
  const { criterio, alvo, entidade, antes, depois, vizinhos = [] } = efeito
  const alvos = [alvo, ...vizinhos.map((vizinho) => vizinho.alvo)]
  if (new Set(alvos).size !== alvos.length)
    throw new Error(`Erro de autoria (alvo "${alvo}"): cada registro precisa de um alvo distinto`)
  const rotulos = alvos.flatMap((registro) => [`${registro}.antes`, `${registro}.depois`])
  if (!rotulos.every(captureLabel))
    throw new Error(
      `Erro de autoria (alvo "${alvo}"): rótulo inválido com o sufixo ".antes" ou ".depois"`,
    )
  validarPonto({ criterio, alvo, entidade, estado: antes })
  validarPonto({ criterio, alvo, entidade, estado: depois })
  if (!sucesso(depois.status) && !sucesso(antes.status))
    throw new Error(
      `Erro de autoria (alvo "${alvo}"): a leitura anterior precisa provar a identidade`,
    )
  for (const vizinho of vizinhos) validarPonto(pontoDoVizinho(criterio, vizinho))
}

async function lerVizinhos(
  captura: Captura,
  vizinhos: readonly Vizinho[],
  fase: 'preparation' | 'readback',
  anteriores: readonly { vizinho: Vizinho; leitura: Leitura }[] = [],
) {
  const leituras: { vizinho: Vizinho; leitura: Leitura }[] = []
  for (const vizinho of vizinhos) {
    const leitura = await captura.phase(fase, vizinho.ler)
    const anterior = anteriores.find((item) => item.vizinho === vizinho)
    if (anterior) exigirLeituraNova(anterior.leitura, leitura)
    leituras.push({ vizinho, leitura })
  }
  return leituras
}

function conferirVizinhos(
  captura: Captura,
  criterio: string,
  momento: 'antes' | 'depois',
  leituras: Awaited<ReturnType<typeof lerVizinhos>>,
) {
  for (const { vizinho, leitura } of leituras) {
    const ponto = pontoDoVizinho(criterio, vizinho)
    conferirEstado(captura, { ...ponto, alvo: `${vizinho.alvo}.${momento}` }, leitura)
  }
}

function exigirLeituraNova(anterior: Leitura, atual: Leitura) {
  const mesmoCorpo = typeof atual.corpo === 'object' && atual.corpo !== null
  if (atual === anterior || (mesmoCorpo && atual.corpo === anterior.corpo))
    throw new Error('A releitura devolveu o mesmo objeto da leitura anterior: faça um GET novo')
}

async function percorrer<T>(captura: Captura, efeito: Efeito<T>): Promise<T> {
  const { criterio, alvo, entidade, ler, executar, antes, depois, vizinhos = [] } = efeito
  const inicial = await captura.phase('preparation', ler)
  conferirEstado(captura, { criterio, alvo: `${alvo}.antes`, entidade, estado: antes }, inicial)
  const vizinhosAntes = await lerVizinhos(captura, vizinhos, 'preparation')
  conferirVizinhos(captura, criterio, 'antes', vizinhosAntes)

  const resposta = await captura.phase('transport', executar)

  const final = await captura.phase('readback', ler)
  exigirLeituraNova(inicial, final)
  conferirEstado(captura, { criterio, alvo: `${alvo}.depois`, entidade, estado: depois }, final)
  const vizinhosDepois = await lerVizinhos(captura, vizinhos, 'readback', vizinhosAntes)
  conferirVizinhos(captura, criterio, 'depois', vizinhosDepois)
  return resposta
}

/**
 * Lê o estado anterior, executa a operação e relê com um GET novo. Uma
 * pré-condição divergente impede a operação. `antes` e `depois` precisam se
 * distinguir pelo status ou por um campo. Devolve o resultado de `executar`,
 * para quem chama conferir a resposta à parte.
 */
export async function provarEfeito<T>(captura: Captura, efeito: Efeito<T>): Promise<T> {
  const { antes, depois } = efeito
  const contradiz = (um: Estado, outro: Estado) =>
    Object.entries(um.campos ?? {}).some(([campo, valor]) => {
      if (outro.ausentes?.includes(campo)) return true
      const oposto = outro.campos?.[campo]
      return oposto !== undefined && oposto !== valor
    })
  if (antes.status === depois.status && !contradiz(antes, depois) && !contradiz(depois, antes))
    throw new Error(
      `Erro de autoria (alvo "${efeito.alvo}"): antes e depois são indistinguíveis e não provam nada`,
    )
  validar(efeito)
  return percorrer(captura, efeito)
}

/**
 * Comprova que uma operação recusada não mudou o estado: o mesmo `estado` vale
 * antes e depois. Exige campos de um corpo de sucesso. O status e o erro da
 * recusa são conferidos em `conferirResposta`, aguardada depois da releitura; um
 * erro lançado ou rejeitado reprova. O apoio exige a função, mas não consegue
 * saber se ela de fato compara status e erro: isso depende da revisão.
 */
export async function provarRecusa<T>(captura: Captura, recusa: Recusa<T>): Promise<T> {
  const { estado, conferirResposta, ...operacao } = recusa
  if (!sucesso(estado.status) || Object.keys(estado.campos ?? {}).length === 0)
    throw new Error(
      `Erro de autoria (alvo "${recusa.alvo}"): a recusa exige campos de um estado legível`,
    )
  if (typeof conferirResposta !== 'function')
    throw new Error(
      `Erro de autoria (alvo "${recusa.alvo}"): a recusa exige conferirResposta para o status e o erro`,
    )
  const efeito = { ...operacao, antes: estado, depois: estado }
  validar(efeito)
  const resposta = await percorrer(captura, efeito)
  await conferirResposta(resposta)
  return resposta
}

/**
 * Para quando não existe GET autorizado. Anota o caso como `prova-pendente`, sem
 * registrar nenhuma leitura de sucesso. O teste pode terminar verde no executor,
 * mas o efeito NÃO foi provado: o caso segue para revisão.
 */
export function registrarProvaPendente(
  info: Pick<TestInfo, 'annotations'>,
  pendencia: { criterio: string; efeito: string; motivo: string },
): { situacao: 'pendente' } {
  const { criterio, efeito, motivo } = pendencia
  if (![criterio, efeito, motivo].every((texto) => texto.trim()))
    throw new Error('Erro de autoria: prova pendente exige criterio, efeito e motivo')
  info.annotations.push({
    type: 'prova-pendente',
    description: `${criterio}: ${efeito}. Motivo: ${motivo}`,
  })
  return { situacao: 'pendente' }
}
