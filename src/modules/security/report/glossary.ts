export interface Term {
  name: string
  pattern: RegExp
  meaning: string
}

const TERMS: readonly Term[] = [
  {
    name: 'Prova de conceito',
    pattern: /prova de conceito|\bPoC\b/i,
    meaning:
      'Passo a passo seguro que mostra que o problema existe, sem estragar nada nem copiar dados reais.',
  },
  {
    name: 'IDOR (acesso a objeto de outra pessoa)',
    pattern: /\bIDOR\b|objeto de outr|id de outr|trocar o (?:id|número)/i,
    meaning:
      'Trocar um número na requisição (por exemplo o código de um pedido) e receber dados de outro cliente.',
  },
  {
    name: 'Tenant (empresa cliente)',
    pattern: /tenant|empresa cliente|multi-?empresa|loja de outra/i,
    meaning: 'Cada empresa que usa o sistema. Uma empresa nunca deve ver dados de outra.',
  },
  {
    name: 'Injeção SQL',
    pattern: /inje[cç][aã]o sql|\bSQLi\b|\bSQL\b/i,
    meaning:
      'Texto digitado pelo usuário que o sistema entrega ao banco de dados como se fosse comando.',
  },
  {
    name: 'XSS (script em página)',
    pattern: /\bXSS\b|cross-site scripting|script em p[aá]gina/i,
    meaning: 'Fazer o navegador de outra pessoa executar um código que o atacante escreveu.',
  },
  {
    name: 'CSRF',
    pattern: /\bCSRF\b/i,
    meaning: 'Enganar o navegador de uma pessoa logada para que ela execute uma ação sem querer.',
  },
  {
    name: 'SSRF',
    pattern: /\bSSRF\b|requisi[cç][aã]o do servidor/i,
    meaning: 'Fazer o próprio servidor acessar endereços internos que só ele alcança.',
  },
  {
    name: 'JWT / token',
    pattern: /\bJWT\b|\btoken\b/i,
    meaning:
      'Chave temporária que prova quem você é depois do login. Quem copia ou forja um token age como a pessoa.',
  },
  {
    name: 'HS256 e RS256 (assinatura do login)',
    pattern: /\bHS256\b|\bRS256\b/i,
    meaning:
      'Dois jeitos de assinar o token de login: HS256 usa um segredo único que só o servidor conhece; RS256 usa um par de chaves, e a chave pública pode ser divulgada.',
  },
  {
    name: 'JWKS (lista de chaves públicas)',
    pattern: /\bJWKS\b|\bJWK\b/i,
    meaning:
      'Página pública do sistema que lista as chaves usadas para conferir se um token de login é verdadeiro.',
  },
  {
    name: 'Confusão de algoritmo',
    pattern: /confus[aã]o de algoritmo|algorithm confusion|alg(?:oritmo)? (?:none|hs256)/i,
    meaning:
      'Enganar o sistema para conferir o token com o método errado: a chave pública, que todos conhecem, passa a valer como segredo e permite fabricar logins.',
  },
  {
    name: 'Poluição de protótipo',
    pattern:
      /prototype pollution|polui[cç][aã]o de prot[oó]tipo|Object\.prototype|__proto__|defaultsDeep/i,
    meaning:
      'Alterar o modelo comum de todos os objetos do programa (Object.prototype) por um dado enviado; a partir daí, campos inesperados aparecem em todo o sistema, como um papel de administrador.',
  },
  {
    name: 'CORS',
    pattern: /\bCORS\b|access-control-/i,
    meaning: 'Regra do navegador que diz quais outros sites podem ler respostas do sistema.',
  },
  {
    name: 'Condição de corrida',
    pattern: /corrida|race condition|gasto duplo|double spend|simult[aâ]ne/i,
    meaning:
      'Dois pedidos enviados ao mesmo tempo passam pela mesma verificação antes de qualquer um registrar o resultado.',
  },
  {
    name: 'Atribuição em massa',
    pattern: /atribui[cç][aã]o em massa|mass assignment/i,
    meaning:
      'O sistema aceita campos que o usuário não deveria poder alterar, como o próprio papel ou saldo.',
  },
  {
    name: 'CWE',
    pattern: /\bCWE-\d+/i,
    meaning: 'Catálogo público de tipos de falha de software. O número identifica o tipo.',
  },
  {
    name: 'OWASP Top 10',
    pattern: /\bOWASP\b|A\d{2}:2021/i,
    meaning:
      'Lista das dez categorias de risco mais comuns em aplicações web, usada como referência de mercado.',
  },
  {
    name: 'CVE',
    pattern: /\bCVE-\d{4}-\d+/i,
    meaning: 'Número público de uma vulnerabilidade conhecida em um produto ou biblioteca.',
  },
  {
    name: 'HttpOnly e Secure (cookies)',
    pattern: /httponly|\bsecure\b|samesite/i,
    meaning:
      'Marcas do cookie: HttpOnly impede que scripts da página o leiam; Secure só o envia por conexão protegida (HTTPS); SameSite limita o envio em outros sites.',
  },
  {
    name: 'Cabeçalho de segurança',
    pattern: /cabe[cç]alho/i,
    meaning: 'Instrução que o servidor envia ao navegador para ativar proteções extras.',
  },
  {
    name: 'Open redirect',
    pattern: /open redirect|redirecionamento aberto/i,
    meaning: 'Link do sistema legítimo que leva a quem clica para um site escolhido pelo atacante.',
  },
  {
    name: 'Segredo',
    pattern: /segredo|senha|chave de api|credencial/i,
    meaning:
      'Senha, chave ou token que não deveria estar escrito no código. No relatório aparece só o começo.',
  },
]

/** Terms that actually occur in the text of the report. */
export function termsIn(text: string): Term[] {
  return TERMS.filter((term) => term.pattern.test(text))
}
