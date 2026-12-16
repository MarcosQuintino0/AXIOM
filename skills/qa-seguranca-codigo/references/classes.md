# Classes de falha: perguntas e buscas

Buscas são pontos de partida em qualquer linguagem. Ajuste os nomes ao framework. Confirme sempre no fluxo real.

## Autorização (maior valor)

- Cada rota e cada função verifica quem chama, a empresa, o dono do objeto e o papel? Procure rotas com id e sem filtro de dono: `findById|findOne|get_object|objects.get|WHERE id`.
- A empresa, o papel ou o usuário vêm do corpo, da query ou de cabeçalhos? Procure `req.body.(role|tenant|userId|isAdmin)` e `request.json`.
- Listagens, exportações, relatórios, busca, GraphQL e websockets aplicam o mesmo filtro que o detalhe?
- Campos: o cliente consegue gravar campos protegidos (papel, saldo, dono, preço)? Procure `create(req.body)`, `update(**data)`, `Object.assign`.
- Funções: rotas de administração, convite, chaves de API e webhooks conferem o papel no servidor, ou só escondem o botão?
- Cache e filas: a chave de cache inclui usuário e empresa? Tarefas em segundo plano revalidam permissão?

## Autenticação e sessão

- Token: algoritmo fixo, assinatura, `exp`, `aud`, `iss`, `kid` e `jku` confiáveis? Procure `verify|decode|algorithms|none|jwks|kid`.
- Reset, convite, verificação e segundo fator: valor aleatório forte, uso único, validade, vínculo ao usuário e à etapa anterior, limite de tentativas. Dá para pular etapas ou reutilizar códigos?
- Limite de tentativas e IP vindos de `X-Forwarded-For` ou outros cabeçalhos do cliente.
- Troca de senha e logout invalidam sessões e tokens antigos? Cookies de sessão e de refresh: `HttpOnly`, `Secure` e `SameSite` verificados como achado próprio (um achado por cookie ou por grupo com a mesma falha), não só citados de passagem em outro achado.
- Mensagens e tempos diferentes revelam se a conta existe?

## Injeção

- SQL e NoSQL: concatenação, `format`, f-string, template, `ORDER BY`, `LIMIT`, nomes de coluna e filtros vindos do cliente. Segunda ordem: dado gravado hoje e usado em consulta depois.
- Comandos e código: `exec|system|popen|eval|Function|subprocess|shell=True`. Templates: `render_template_string|compile`.
- XML e entidades externas, expressões regulares do usuário, cabeçalhos e logs.

## SSRF, redirecionamentos e arquivos

- URL do usuário em `fetch|axios|requests|HttpClient|curl|file_get_contents`, webhooks, importações, imagens remotas, pré-visualização. A validação cobre redirecionamentos, DNS, IPv6, `0`, decimal e hexadecimal, `@` e `#`?
- Redirecionamento aberto: destino do cliente em `redirect|Location|next|return_to|returnTo|url` (login, logout, callback). Teste dinamicamente cada parâmetro com `curl -s -o /dev/null -w '%{redirect_url}\n' "$BASE/login?next=//127.0.0.2:9/qa-redirecionamento"` e variações (`https://`, `\\`, `/\\`); não deixe como hipótese só de código.
- Valores em fluxos de dinheiro: hipotetize reembolso, crédito ou desconto maior que o valor pago (reembolso > pago, reembolsos parciais somando mais que o total, reembolso depois de desconto, quantidade ou valor negativo).
- Caminhos: `path.join|open|sendFile` com nome do usuário, `..`, caminhos absolutos, links simbólicos, extração de zip.
- Upload: tipo, extensão, tamanho, nome final, pasta servida como código, SVG e HTML.

## Garantias de autenticação em todas as superfícies

- Cada garantia (login, segundo fator, reautenticação, permissão, limite) vale em toda superfície que chega à mesma ação: REST, GraphQL, rotas alternativas ou antigas, websockets, links de exportação e download, páginas renderizadas no servidor. Liste as superfícies do mapa e repita o teste em cada uma; uma só sem a checagem derruba a garantia.
- Exposição de dados sensíveis por superfície alternativa: para cada entidade com campo mascarado ou omitido (e-mail, documento, telefone, segredo, saldo), compare a resposta de TODA superfície que devolve a mesma entidade (REST, GraphQL, exportação, websocket, versão antiga, notificações), por papel. Mascarado em uma e completo em outra é achado.

## Injeção em formatos de saída

- Cada exportação ou download (CSV, XLSX, PDF, HTML, e-mail, logs) e cada família de campo que entra nele: células iniciadas por `=`, `+`, `-`, `@` sem neutralização, escape de aspas, quebra de linha e cabeçalhos. Teste todos os formatos e todas as famílias de campo, não só um. Cada caminho de exportação (CSV, XLSX, relatório agendado, download em lote) precisa neutralizar fórmulas; confira o código de cada um separadamente.

## Cliente (navegador)

- XSS armazenado, refletido e no DOM: `innerHTML|dangerouslySetInnerHTML|v-html|document.write|| safe`. Mensagens de erro, nomes de arquivo e campos de relatórios.
- CORS com origem refletida e credenciais, CSRF em ações de mudança de estado, `postMessage`, tokens em `localStorage` e na URL.

## Lógica de negócio e concorrência

- Valores: preço, quantidade e desconto vêm do cliente? Negativos, zero, decimais, estouro, arredondamento, moeda.
- Cupom, crédito, cartão-presente e reembolso: limites por uso e por usuário, reaproveitamento, soma de reembolsos acima do pago, reembolso após cancelamento.
- Estados: transições permitidas só em ordem? Dá para pular etapas (pagar sem confirmar, concluir sem pagar) ou voltar atrás?
- Tempo: expiração, janelas, fuso, uso depois de vencido.
- Corrida: só descarte depois de 3 rajadas sincronizadas (`qa seguranca rajada`; seguro até 5, ativo até `rajada_max`, padrão 20). Ler, decidir e gravar sem trava. Procure `findOne` seguido de `save|update` sem transação, `FOR UPDATE`, `$inc` ou restrição única. Use a rajada (no máximo 50 pedidos), nunca laços longos.
- Idempotência: repetir uma requisição duplica o efeito?
- Invariantes de dinheiro: o total devolvido ou creditado nunca passa do efetivamente pago (depois de descontos, cupons e créditos). Teste operação parcial, repetida e a soma de várias operações sobre o mesmo pedido, não só uma chamada.

## Desserialização, protótipo, segredos e criptografia

- `pickle|yaml.load|unserialize|ObjectInputStream|node-serialize`, mescla de objetos com dados do usuário (`merge|extend|__proto__`).
- Segredos no código, em arquivos de ambiente versionados, em respostas de erro e em logs. Mascare o valor no relatório.
- `md5|sha1|Math.random|random.random|ECB`, comparação de segredos com `==`, TLS sem verificação, chaves fixas.

## Dependências e configuração

- Confirme se a função vulnerável é usada. Dependência só de desenvolvimento tem prioridade baixa.
- Modo de depuração, painéis, listagem de diretório, CORS aberto, cabeçalhos ausentes, serviços sem autenticação.
