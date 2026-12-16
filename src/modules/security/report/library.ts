import { maskSecrets } from '../mask.js'
import { restoreLines } from '../proof-text.js'

export interface ClassText {
  key: string
  matches: readonly number[]
  title: RegExp
  why: string
  fix: string
}

/** Generic lay explanations per vulnerability class. Findings only add what is specific to them. */
const CLASSES: readonly ClassText[] = [
  {
    key: 'acesso',
    matches: [639, 284, 285, 862, 863, 566, 915, 269, 639],
    title:
      /acesso|permiss|idor|tenant|outra empresa|outro (?:usu|cliente)|papel|privil[eé]gio|autoriza/i,
    why: 'O sistema deixa uma pessoa ver ou alterar o que pertence a outra pessoa ou empresa, ou usar funções que deveriam ser só da administração. Isso expõe dados de clientes e permite fraudes.',
    fix: 'Confira no servidor, a cada requisição, quem está logado e se essa pessoa pode mexer naquele objeto específico (dono, empresa e papel). Nunca confie em ids, papéis ou empresas enviados pelo navegador.',
  },
  {
    key: 'injecao',
    matches: [89, 564, 943, 78, 77, 94, 95, 917, 90, 643],
    title: /inje[cç][aã]o|sql|comando|template|ssti/i,
    why: 'Texto digitado por quem usa o sistema é tratado como comando pelo banco de dados ou pelo servidor. Quem sabe disso pode ler, alterar ou apagar dados e, em alguns casos, controlar o servidor.',
    fix: 'Use consultas parametrizadas (valores separados do comando) ou o construtor de consultas da biblioteca. Para nomes de colunas ou ordenação, aceite apenas valores de uma lista fixa.',
  },
  {
    key: 'xss',
    matches: [79, 80, 116],
    title: /xss|script em p[aá]gina|html/i,
    why: 'Um texto malicioso salvo ou refletido na página roda como código no navegador de outra pessoa, que pode ter a sessão roubada ou ações feitas em seu nome.',
    fix: 'Escape tudo o que vem do usuário ao montar HTML (use o escape automático do framework) e evite inserir HTML bruto. Adicione uma política de segurança de conteúdo (CSP).',
  },
  {
    key: 'ssrf',
    matches: [918],
    title: /ssrf|requisi[cç][aã]o do servidor/i,
    why: 'O servidor pode ser levado a acessar endereços que só ele alcança, como serviços internos e dados de configuração da nuvem, e devolver o resultado a quem pediu.',
    fix: 'Aceite apenas endereços de uma lista permitida, resolva o nome e bloqueie endereços internos e de loopback antes de conectar, e não siga redirecionamentos sem repetir a checagem.',
  },
  {
    key: 'arquivo',
    matches: [22, 23, 36, 73, 434, 98, 59],
    title: /arquivo|caminho|path|upload|traversal/i,
    why: 'Um nome de arquivo ou caminho informado pelo usuário permite ler, gravar ou executar arquivos fora da pasta prevista.',
    fix: 'Gere os nomes de arquivo no servidor, resolva o caminho final e confira que ele continua dentro da pasta permitida, e limite tipo e tamanho de uploads.',
  },
  {
    key: 'segredo',
    matches: [798, 259, 321, 312, 532, 200, 522],
    title: /segredo|senha|chave|credencial|token exposto|vaza/i,
    why: 'Uma senha, chave ou token ficou escrita no código, em um arquivo ou na resposta do sistema. Qualquer pessoa com acesso a ela pode agir como o sistema ou como o usuário.',
    fix: 'Revogue e troque o segredo agora, guarde-o em variável de ambiente ou cofre de segredos e remova-o do histórico e dos arquivos publicados.',
  },
  {
    key: 'autenticacao',
    matches: [287, 288, 306, 307, 384, 613, 620, 640, 347, 345, 290, 294, 295, 521, 330, 331],
    title: /autentica|login|senha|token|jwt|sess[aã]o|mfa|segundo fator|reset|convite|c[oó]digo/i,
    why: 'A prova de quem você é pode ser forjada, adivinhada, reaproveitada ou pulada. Quem consegue isso entra como outra pessoa, inclusive como administrador.',
    fix: 'Valide a assinatura e todos os campos do token no servidor com algoritmo fixo, use códigos aleatórios de uso único com validade curta, limite tentativas e exija a etapa anterior antes de liberar a próxima.',
  },
  {
    key: 'logica',
    matches: [840, 841, 362, 367, 770, 799, 639, 20, 1021],
    title:
      /neg[oó]cio|saldo|cupom|cr[eé]dito|reembolso|pre[cç]o|quantidade|estado|corrida|simult|gasto duplo|etapa/i,
    why: 'Uma regra do negócio pode ser burlada (valores, estados, limites ou ordem das etapas), o que gera prejuízo financeiro sem nenhuma invasão técnica.',
    fix: 'Calcule valores e confira estados e limites no servidor, faça a verificação e a gravação juntas em uma transação com trava e rejeite etapas fora da ordem.',
  },
  {
    key: 'csrf',
    matches: [352, 346],
    title: /csrf|origem|cors/i,
    why: 'Outro site consegue fazer o navegador de uma pessoa logada executar ações no sistema, ou ler respostas que deveriam ser privadas.',
    fix: 'Exija token anti-CSRF ou cookies SameSite=Lax/Strict nas ações que alteram dados e restrinja o CORS a origens conhecidas, sem combinar origem aberta com credenciais.',
  },
  {
    key: 'redirect',
    matches: [601],
    title: /redirect|redirecionamento/i,
    why: 'Um link do sistema legítimo leva a pessoa para um site escolhido pelo atacante, o que facilita golpes e roubo de códigos de login.',
    fix: 'Aceite apenas caminhos internos ou destinos de uma lista permitida e ignore endereços completos recebidos do usuário.',
  },
  {
    key: 'desserializacao',
    matches: [502, 1321, 915],
    title: /desserializ|prot[oó]tipo|pollution/i,
    why: 'Dados recebidos são reconstruídos como objetos ou mesclados sem filtro, o que pode alterar o comportamento do sistema ou executar código.',
    fix: 'Use formatos simples (JSON) com validação de esquema, bloqueie chaves como __proto__ e constructor e nunca desserialize objetos de origem não confiável.',
  },
  {
    key: 'dependencia',
    matches: [1104, 937, 1035],
    title: /depend[eê]ncia|biblioteca|cve|vers[aã]o/i,
    why: 'Uma biblioteca usada pelo sistema tem uma falha pública conhecida, e ferramentas de ataque automáticas já procuram por ela.',
    fix: 'Atualize a biblioteca para a versão corrigida, rode os testes e avalie se o trecho vulnerável é realmente usado pelo sistema.',
  },
  {
    key: 'configuracao',
    matches: [16, 2, 1004, 614, 693, 942, 489, 1188],
    title: /configura|cabe[cç]alho|cookie|debug|exposi|porta/i,
    why: 'Uma configuração insegura deixa o sistema com proteções desligadas ou mostrando informação demais, o que ajuda quem quer atacá-lo.',
    fix: 'Ative as proteções padrão (cabeçalhos de segurança, cookies HttpOnly/Secure/SameSite), desligue modos de depuração e exponha apenas o que é necessário.',
  },
]

const GENERIC: ClassText = {
  key: 'geral',
  matches: [],
  title: /./,
  why: 'Esta falha enfraquece a proteção do sistema e pode ser usada para acessar ou alterar o que não deveria.',
  fix: 'Corrija a causa descrita no campo "onde está" e repita a prova abaixo para confirmar que o problema deixou de existir.',
}

/** Pick the class by CWE first and by title words second. */
export function classFor(cwes: readonly string[], title: string): ClassText {
  const numbers = cwes.map((cwe) => Number(/\d+/.exec(cwe)?.[0]))
  return (
    CLASSES.find((item) => numbers.some((number) => item.matches.includes(number))) ??
    CLASSES.find((item) => item.title.test(title)) ??
    GENERIC
  )
}

const LONG_RESULT = 120
const MARKER_MAX = 120
const QUOTED = /«([^»]{3,60})»|`([^`]{3,60})`|"([^"]{3,60})"/

/** The marker a reader looks for: the written one, or the first quoted text of a long result. */
export function resultMarker(step: {
  procure?: string | undefined
  resultado_esperado: string
}): string {
  const written = step.procure ?? ''
  const found = QUOTED.exec(step.resultado_esperado)
  const derived =
    step.resultado_esperado.length < LONG_RESULT
      ? ''
      : (found?.[1] ?? found?.[2] ?? found?.[3] ?? '')
  return maskSecrets(written || derived).slice(0, MARKER_MAX)
}

/** Restoration value for proofs whose change does not affect later ones: reset once at the end. */
export const FINAL_RESET = 'ao_final'
export const DEFAULT_RESTORE =
  'Apague ou desfaça apenas os dados de teste criados nos passos acima (contas, pedidos, arquivos) e confirme que o estado inicial voltou. Se o sistema permitir, reinicie o ambiente de laboratório.'
export const DEFAULT_PRECONDITION = 'Ambiente de teste autorizado, com contas e dados sintéticos.'

/** Proofs whose restoration is the lab reset change global state: they go last, in every view. */
export function resetLast<T extends { poc: { restauracao: string } }>(
  findings: readonly T[],
  reset: string | undefined,
): T[] {
  const global = (item: T) =>
    reset !== undefined && restoreLines(item.poc.restauracao).some((line) => line === reset)
  return [...findings.filter((item) => !global(item)), ...findings.filter(global)]
}
