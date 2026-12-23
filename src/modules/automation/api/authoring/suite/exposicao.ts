/**
 * Procura, em uma resposta HTTP já recebida pelo teste, sinais de que o serviço
 * expôs detalhes internos. A função olha apenas o texto entregue por quem chama:
 * não lê logs, não envia requisições e não tenta provocar erros.
 *
 * Não encontrar indício NÃO é uma avaliação de segurança. Significa só que os
 * padrões conhecidos não apareceram nesta resposta. Nomes de exceção sem pacote,
 * senhas em HTML, XML ou formulário e formatos de segredo sem prefixo conhecido,
 * por exemplo, ficam fora do alcance.
 *
 * Os resultados trazem somente categorias, nunca trechos do corpo.
 */
import type { Captura } from './conferencia.js'

const categoriasDeBloqueio = [
  'pilha-java',
  'excecao-qualificada',
  'pilha-node',
  'pilha-python',
  'pilha-dotnet',
  'erro-php',
  'erro-de-banco',
  'chave-privada',
  'token-de-servico',
] as const

const categoriasDeRevisao = [
  'excecao-citada',
  'instrucao-sql',
  'jwt',
  'campo-de-credencial',
  'caminho-do-servidor',
] as const

export type Categoria = (typeof categoriasDeBloqueio)[number] | (typeof categoriasDeRevisao)[number]

export interface RespostaRecebida {
  texto?: string | undefined
  tipoConteudo?: string | undefined
  /** Declare somente quando o contrato prevê resposta sem corpo, como em um 204. */
  semCorpo?: boolean
  /**
   * Nomes de campos JSON que guardam texto digitado por usuários. Neles, o nome
   * de uma exceção vira `excecao-citada` (revisão), que pode ser aceita com
   * motivo. Pilhas, erros de banco e segredos continuam bloqueando. A análise
   * nunca presume quais campos são livres.
   */
  camposDeTextoLivre?: readonly string[]
}

export interface Analise {
  situacao: 'sem-indicio' | 'exposicao' | 'revisar' | 'nao-avaliada'
  bloqueios: Categoria[]
  revisoes: Categoria[]
}

const limiteDeBytes = 1024 * 1024

type Detector = (texto: string) => boolean

const algum =
  (...padroes: RegExp[]): Detector =>
  (texto) =>
    padroes.some((padrao) => padrao.test(texto))

const todos =
  (...padroes: RegExp[]): Detector =>
  (texto) =>
    padroes.every((padrao) => padrao.test(texto))

// Cada quantificador é limitado ou ancorado em um prefixo fixo, para o custo crescer
// de forma linear com o tamanho do texto.
const excecaoQualificada = algum(
  /\b(?:java|javax|jakarta|kotlin|org\.(?:springframework|hibernate|apache|postgresql)|oracle\.jdbc)\.(?:[\w$]{1,60}\.){0,8}[A-Z][\w$]{0,80}(?:Exception|Error)\b/u,
  /\b(?:[a-z][a-z\d_]{0,40}\.){2,8}[A-Z][\w$]{0,80}Exception\b/u,
  /\bSystem\.(?:[A-Z]\w{0,40}\.){0,5}[A-Z]\w{0,80}Exception\b/u,
)

function contemJwt(texto: string) {
  return (texto.match(/eyJ[\w.-]*/gu) ?? []).some((trecho) => {
    const [cabecalho = '', corpo = '', assinatura] = trecho.split('.')
    return cabecalho.length > 8 && corpo.startsWith('eyJ') && assinatura !== undefined
  })
}

const detectores: Readonly<Record<Exclude<Categoria, 'excecao-citada'>, Detector>> = {
  'pilha-java': algum(
    /\bat [\w$./@-]{1,300}\.[\w$<>]{1,100}\((?:[\w$-]{1,100}\.(?:java|kt):\d{1,7}|Native Method|Unknown Source)\)/u,
  ),
  'excecao-qualificada': excecaoQualificada,
  'pilha-node': algum(
    /\bat [^\n()]{0,200}\((?:file:\/\/)?(?:\/|[A-Za-z]:[\\/]|node:|webpack:)[^\n()]{0,300}:\d{1,7}:\d{1,7}\)/u,
    /\bat (?:async )?(?:file:\/\/)?(?:\/|[A-Za-z]:\\|node:)[^\s()]{1,300}\.[cm]?[jt]sx?:\d{1,7}:\d{1,7}/u,
  ),
  'pilha-python': todos(
    /Traceback \(most recent call last\)/u,
    /File "[^"\n]{1,300}", line \d{1,7}/u,
  ),
  'pilha-dotnet': algum(/ in (?:[A-Za-z]:\\|\/)[^\n:]{1,300}\.(?:cs|vb|fs):line \d{1,7}/u),
  'erro-php': todos(
    /(?:Fatal|Parse) error(?:<\/b>)?:/u,
    /(?:\/|[A-Za-z]:\\)[\w.\\/ -]{0,300}\.php(?:<\/b>)?(?: on line |:)(?:<b>)?\d/u,
  ),
  'erro-de-banco': algum(
    /\b(?:ORA|PLS)-\d{5}:/u,
    /\bSQLSTATE\[\w{1,10}\]/u,
    /syntax error at or near/iu,
    /You have an error in your SQL syntax/iu,
    /Unclosed quotation mark after the character string/iu,
    /\b(?:SQLServerException|PSQLException|SQLSyntaxErrorException|SQLITE_(?:ERROR|CONSTRAINT))\b/u,
    /violates (?:unique|foreign key|check|not-null) constraint/iu,
    /relation "[^"\n]{1,100}" does not exist/u,
  ),
  'chave-privada': algum(/-----BEGIN (?:[A-Z\d]{1,20} ){0,3}PRIVATE KEY(?: BLOCK)?-----/u),
  'token-de-servico': algum(
    /\b(?:AKIA|ASIA)[\dA-Z]{16}\b/u,
    /\bgh[pousr]_[A-Za-z\d]{36}/u,
    /\bgithub_pat_\w{40}/u,
    /\bglpat-[\w-]{20}/u,
    /\bxox[baprs]-[A-Za-z\d-]{20}/u,
    /\bsk_live_[A-Za-z\d]{20}/u,
    /\bAIza[\w-]{35}/u,
  ),
  'instrucao-sql': algum(
    /\bselect\s{1,20}(?:\*|[\w."`]{1,60}(?:\s{0,5},\s{0,5}[\w."`]{1,60}){1,20})\s{1,20}from\s{1,20}[\w."`]{1,100}/iu,
    /\bSELECT\s{1,20}[\w."`]{1,60}\s{1,20}FROM\s{1,20}[\w."`]{1,100}/u,
    /\bselect\s{1,20}[\w."`]{1,60}\s{1,20}from\s{1,20}[\w."`]{1,100}\s{1,20}where\s{1,20}[\w."`]{1,60}\s{0,5}(?:=|<|>|!=|like\b|in\s{0,5}\()/iu,
    /\binsert\s{1,20}into\s{1,20}[\w."`]{1,100}\s{0,20}\([^()\n]{1,300}\)\s{0,20}values\b/iu,
    /\bupdate\s{1,20}[\w."`]{1,100}\s{1,20}set\s{1,20}[\w."`]{1,60}\s{0,5}=/iu,
    /\bdelete\s{1,20}from\s{1,20}[\w."`]{1,100}\s{1,20}where\s{1,20}[\w."`]{1,60}\s{0,5}(?:=|<|>|!=)/iu,
  ),
  jwt: contemJwt,
  // Essa categoria depende do nome do campo e é tratada na leitura do JSON.
  'campo-de-credencial': () => false,
  'caminho-do-servidor': algum(
    /(?:^|[\s"'=(])\/(?:home|var|usr|opt|etc|srv|root)\/[\w.-]{1,100}\/[\w.-]/u,
    /(?:^|[\s"'=(])[A-Za-z]:\\[\w .()-]{1,100}\\[\w.-]/u,
  ),
}

const palavrasDeCredencial = new Set(['senha', 'password', 'passwd', 'secret', 'hash'])

function campoDeCredencial(nome: string) {
  return nome
    .replace(/([a-z\d])([A-Z])/gu, '$1 $2')
    .toLowerCase()
    .split(/[\s_.-]+/u)
    .some((palavra) => palavrasDeCredencial.has(palavra))
}

const mascarado = (valor: string) =>
  /^(?:[*•#xX.\s-]*|[[<(]?(?:redacted|masked|hidden|oculto|mascarado)[\])>]?)$/iu.test(valor)

const categorias = [...categoriasDeBloqueio, ...categoriasDeRevisao]

function examinar(texto: string, achados: Set<Categoria>, textoLivre = false) {
  for (const categoria of categorias) {
    if (categoria === 'excecao-citada' || !detectores[categoria](texto)) continue
    achados.add(textoLivre && categoria === 'excecao-qualificada' ? 'excecao-citada' : categoria)
  }
}

interface No {
  valor: unknown
  campo: string
  /** O próprio nó ou um ancestral está em um campo com nome de credencial. */
  sigiloso: boolean
}

function filhos({ valor, campo, sigiloso }: No, achados: Set<Categoria>): No[] {
  if (Array.isArray(valor)) return valor.map((item: unknown) => ({ valor: item, campo, sigiloso }))
  if (typeof valor !== 'object' || valor === null) return []
  return Object.entries(valor).map(([nome, item]: [string, unknown]) => {
    examinar(nome, achados)
    return { valor: item, campo: nome, sigiloso: sigiloso || campoDeCredencial(nome) }
  })
}

// Booleanos, nulos e contêineres vazios não carregam um segredo.
const segredoAparente = (valor: unknown) =>
  typeof valor === 'number' || (typeof valor === 'string' && !mascarado(valor))

// Percorre com pilha própria: um JSON muito aninhado não estoura a recursão.
function examinarJson(raiz: unknown, livres: ReadonlySet<string>, achados: Set<Categoria>) {
  const pendentes: No[] = [{ valor: raiz, campo: '', sigiloso: false }]
  for (let no = pendentes.pop(); no; no = pendentes.pop()) {
    const { valor, campo, sigiloso } = no
    if (sigiloso && segredoAparente(valor)) achados.add('campo-de-credencial')
    if (typeof valor === 'string') {
      examinar(valor, achados, livres.has(campo))
      continue
    }
    for (const filho of filhos(no, achados)) pendentes.push(filho)
  }
}

function lerJson(texto: string): { valor: unknown } | undefined {
  try {
    const valor: unknown = JSON.parse(texto)
    return { valor }
  } catch {
    return undefined
  }
}

function tipoTextual(tipoConteudo: string | undefined) {
  const tipo = (tipoConteudo ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? ''
  return (
    tipo === '' ||
    tipo.startsWith('text/') ||
    /(?:[/+](?:json|xml)|\/(?:javascript|x-www-form-urlencoded|graphql))$/u.test(tipo)
  )
}

function avaliavel(texto: string, tipoConteudo: string | undefined) {
  return (
    texto.length > 0 &&
    texto.length <= limiteDeBytes &&
    Buffer.byteLength(texto) <= limiteDeBytes &&
    !texto.includes('\u0000') &&
    tipoTextual(tipoConteudo)
  )
}

function resultado(achados: ReadonlySet<Categoria>): Analise {
  const bloqueios: Categoria[] = categoriasDeBloqueio.filter((item) => achados.has(item))
  const revisoes: Categoria[] = categoriasDeRevisao.filter((item) => achados.has(item))
  const pendente = revisoes.length ? 'revisar' : 'sem-indicio'
  return { situacao: bloqueios.length ? 'exposicao' : pendente, bloqueios, revisoes }
}

/**
 * Classifica o corpo de uma resposta. Corpo ausente (com ou sem `semCorpo`),
 * vazio sem `semCorpo`, binário ou acima de 1 MiB resulta em `nao-avaliada`,
 * nunca em `sem-indicio`. JSON válido tem chaves e valores decodificados
 * avaliados; o restante é lido como texto. Sob um campo com nome de credencial,
 * em qualquer profundidade, número ou texto sem máscara pede revisão.
 */
export function analisarExposicao(resposta: RespostaRecebida): Analise {
  const { texto, tipoConteudo, semCorpo, camposDeTextoLivre = [] } = resposta
  const achados = new Set<Categoria>()
  const naoAvaliada: Analise = { situacao: 'nao-avaliada', bloqueios: [], revisoes: [] }
  // Em tempo de execução, o chamador pode entregar um corpo ausente ou não textual.
  if (typeof texto !== 'string') return naoAvaliada
  if (semCorpo === true) {
    if (texto !== '') throw new Error('A resposta foi declarada sem corpo, mas veio com conteúdo')
    return resultado(achados)
  }
  if (!avaliavel(texto, tipoConteudo)) return naoAvaliada
  const json = lerJson(texto)
  if (json) examinarJson(json.valor, new Set(camposDeTextoLivre), achados)
  else examinar(texto, achados)
  return resultado(achados)
}

export type Aceites = Readonly<Partial<Record<Categoria, string>>>

function conferirAceites(aceitos: Aceites) {
  const permitidas: readonly string[] = categoriasDeRevisao
  for (const [categoria, motivo] of Object.entries(aceitos)) {
    if (!permitidas.includes(categoria))
      throw new Error('Só categorias de revisão podem ser aceitas')
    if (!motivo.trim()) throw new Error(`Informe o motivo para aceitar ${categoria}`)
  }
}

/**
 * Registra uma única leitura `exposicao` esperando `sem-indicio`. Recebe somente
 * a resposta HTTP do teste, não os logs do serviço, e a ausência de indício não
 * é uma avaliação de segurança. Lança erro técnico quando a resposta não pode
 * ser avaliada e erro de autoria quando um aceite é inválido.
 */
export function conferirRespostaSegura(
  captura: Captura,
  entrada: { criterio: string; alvo: string; resposta: RespostaRecebida; aceitos?: Aceites },
): Analise {
  const { criterio, alvo, resposta, aceitos = {} } = entrada
  conferirAceites(aceitos)
  const analise = analisarExposicao(resposta)
  if (analise.situacao === 'nao-avaliada')
    throw new Error(
      'Resposta não avaliada: corpo ausente, vazio sem semCorpo, binário ou acima de 1 MiB',
    )
  const pendentes = analise.revisoes.filter((categoria) => aceitos[categoria] === undefined)
  let observado = pendentes.length ? `revisar: ${pendentes.join('+')}` : 'sem-indicio'
  if (analise.bloqueios.length) observado = `exposicao: ${analise.bloqueios.join('+')}`
  captura.equal({
    criterion: criterio,
    subject: { stage: 'api', target: alvo, field: 'exposicao' },
    actual: observado,
    expected: 'sem-indicio',
  })
  return analise
}

interface ChamadaRespondida {
  status: number
  metodo: string
  rota: string
}

function rotaSegura(rota: string) {
  const semConsulta = rota.split(/[?#]/u, 1)[0] ?? ''
  const semOrigem = semConsulta.replace(/^[a-z][a-z\d+.-]{0,20}:\/\/[^/]*/iu, '')
  // Cortar o caminho pode deixar visível o começo de uma credencial.
  if (semOrigem.length > 200) return '/:oculto'
  const segmentos = semOrigem.split('/')
  return segmentos
    .map((parte) => {
      const achados = new Set<Categoria>()
      examinar(parte, achados)
      return achados.size || /[\p{Cc}\s]/u.test(parte) ? ':oculto' : parte
    })
    .join('/')
}

/** Identifica a chamada pelo verbo HTTP, pela rota sem consulta e pelo status. */
export function resumoSeguroDaResposta({ status, metodo, rota }: ChamadaRespondida): string {
  const verbo = /^[a-z]{1,10}$/iu.test(metodo) ? metodo.toUpperCase() : 'HTTP'
  return `${verbo} ${rotaSegura(rota) || '/'} respondeu ${String(status)}`
}

/** Interrompe a preparação quando o status não é o previsto, sem expor o corpo. */
export function exigirStatus(chamada: ChamadaRespondida, esperado: number): void {
  if (chamada.status !== esperado)
    throw new Error(
      `Preparação não atendida: ${resumoSeguroDaResposta(chamada)}, esperado ${String(esperado)}`,
    )
}
