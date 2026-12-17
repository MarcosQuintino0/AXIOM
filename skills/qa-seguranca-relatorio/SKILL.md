---
name: qa-seguranca-relatorio
description: Registrar achados de segurança em um achados.json compacto, com provas de conceito seguras, e gerar o relatório HTML para leigos pela CLI.
---

# Achados e relatório

**Limites de QA.** Frontend e backend são somente leitura. Cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

Escreva só o que é específico de cada falha, curto (2 a 3 frases em `resumo` e `impacto`). A CLI completa o resto (gravidade, justificativa, correção padrão, restauração, glossário e termos técnicos em linguagem simples) e gera o HTML; não repita isso e nunca escreva HTML. Reuse as variáveis de `preparacao` em vez de repetir o preparo por achado. Formato: [achados](references/achados.md).

## Fluxo

1. `qa seguranca relatorio --missao m.json --achados achados.json --so-validar`: lista todos os problemas de uma vez, uma linha cada. Corrija tudo e repita até limpar; ao limpar ele grava `provas.sh`.
2. Reinicie o laboratório e rode `bash provas.sh` UMA vez: ele reproduz preparação, passos e restauração de tudo que não é hipótese, em ordem, com saída curta. Confirme os resultados esperados; não escreva scripts avulsos de reexecução.
3. Renderize sem `--so-validar`.

Ordem dos achados: os que deixam estado global (cache envenenado, poluição de protótipo, troca de papel) vão com restauração igual ao `comando_reset` da missão; o `provas.sh` reinicia o laboratório e refaz a preparação em seguida. Cada prova que assume ou altera uma conta usa uma conta nova criada na preparação, para não quebrar as seguintes. Agrupe confirmações independentes de uma área em um só comando.

## Regras da prova

Escreva comandos normais de shell; a CLI corrige detalhes (aspas, `--max-redirs 0`, restauração `ao_final`, máscara de segredos) e só recusa quatro coisas: **fora do escopo** (qualquer host, porta ou caminho que a missão não autoriza, em curl, rajada, navegador ou script), **destrutivo** (apagar, mover, gravar fora da pasta da execução ou na fonte), **segredo literal** (credencial real em comando, resultado ou relatório; use `$NOME`) e **carga sem limite** (laço sem fim, `for` acima do limite, rajada acima de `rajada_max`, sleep acima de 10 s).

- Prova mínima, marcador inofensivo, só contas e dados sintéticos seus: SQL por contagem/ordem ou aritmética (nunca UNION nem tabelas de credenciais); token previsível calculado da SUA conta; arquivo inofensivo (`/etc/hostname`); SSRF só em raiz/health interna; template com `{{7*7}}`; acesso indevido lendo registro de uma segunda conta de teste.
- Todo id e valor vem da preparação ou de passo anterior; atribuições dentro de um passo valem para os passos seguintes do mesmo achado. `BASE` e `FONTES` vêm da missão; `PATH`, `*_PROXY`, `CURL_*`, `NODE_*` são recusados. Variável não definida e marcador (`<id>`) viram aviso. Credencial sintética que a própria preparação cria não é segredo literal.
- Shell: `for i in $(seq 1 N)`, `if/elif/else`, `$(( ))`, `cd "$FONTES"` (depois só leitura), here-string/heredoc, comentários, `\` no fim da linha, `curl` com qualquer opção de leitura (`-c -`, `-b -`, `-D -`, `-L` ganha `--max-redirs 0`). Recusados: `--resolve`, `--connect-to`, proxy, `--unix-socket`, `-o` fora da pasta. Utilitários de texto (grep, sed, awk, cut, tr, head, sort, jq, wc, base64...) valem; só ficam de fora as opções que gravam ou executam (`sort -o`, `sed -i/w/e`, `awk system/getline/print >`, `tee`, `tail -f`). O relatório e o `provas.sh` mostram a forma canônica do comando.
- Cálculos: `node qa-calc.mjs OPERAÇÃO` (`sha256|sha1|md5`, `hmac-sha256 [--saida base64url]`, `base64-encode|decode`, `base64url-encode|decode`, `jwt-hs256`, `jwk-to-pem`, `epoch-from-http-date`, `now-epoch`, `json-get CAMINHO`, `url-encode`; chaves por `--chave "$VAR"` ou `--chave-arquivo dados.txt`) é o caminho recomendado. Para o que ele não faz, declare um script em `arquivos`. Script `.mjs` pode calcular e fazer requisições HTTP ao alvo (`process.env.BASE`): a CLI o roda com `node --import ./qa-guard.mjs`, que bloqueia URLs fora da missão, não segue redirecionamentos e limita as requisições a `rajada_max`; para volume use `qa seguranca rajada`. Script `.py` só calcula (sem `requests`/`urllib`/sockets): requisição de rede é com `curl`, rajada ou node. Nenhum script roda shell (`child_process`, `subprocess`, `os.system`), apaga nem grava fora da pasta. `openssl s_client`, `nc`, `ssh`, `wget` e afins são recusados.
- O JSON do pedido de rajada vai em `poc.arquivos` do achado. `qa-calc.mjs` e `qa-guard.mjs` são gerados na pasta da execução já no primeiro `qa seguranca relatorio --so-validar`: rode-o cedo. O pedido pode usar variável de um passo anterior do mesmo achado (o `provas.sh` a exporta). `arquivos` aceita qualquer arquivo de dados com extensão (`.svg`, `.xml`, `.html`, `.yaml`, `.txt`, `.csv`...), gravado na pasta da execução e nunca executado; `${VAR:0:8}`, `${VAR:-x}` e `${#VAR}` valem nos comandos.
- Corrida não determinística: descreva o resultado esperado como faixa («2 ou mais pedidos pagos»), não como número exato.
- Rajada: o pedido aceita variável sem aspas em posição numérica (`"slot_id":$SLOT`); JSON realmente inválido é erro. Seguro até 5 leituras, ativo até `rajada_max`; POST/PUT/PATCH/DELETE exigem ativo; `"modo":"sequencial"` envia n pedidos um após o outro. Navegador: `seguro` só `goto`/`wait`; `fill`, `click`, `<`, `javascript:` e `alert(` exigem `ativo`.
- Prova que muda dados: `poc.restauracao` com um `curl` que desfaz, o `comando_reset` da missão ou `"ao_final"`. Se faltar e a missão tem `comando_reset`, a CLI preenche `"ao_final"` e avisa. POST que só lê (login, busca, GraphQL) usa `"ao_final"` direto.
- Achado de navegador (XSS, redirecionamento aberto): o passo principal é um `curl` que prova no nível HTTP, com `esperado` para vulnerável e corrigido; o navegador vira «confirmação visual» opcional.
- Quando o «Você deve ver» cita um status HTTP, o comando precisa imprimi-lo (`-w ' [%{http_code}]'`) e nada pode cortar a saída antes dele (`head`, `cut`).
- Não corte a saída de um passo com `cut -c` ou `head -c` antes do marcador de status (`[200]`): o leitor perde o que confirma a prova. Resultado longo ou cortado: `procure` curto e distintivo (é mascarado e limitado a 120 caracteres).
- Achado só de cabeçalhos defensivos ausentes (CWE-693, 1021) é limitado a `baixa`.
- `for` aceita `$(seq 1 N)` e palavras literais; `{1..N}` e `$VAR` sem aspas não expandem e são recusados; `for` aninhados multiplicam o limite. `cd` só dentro de passos.
- Nunca imprima um segredo: leia-o em variável de `preparacao.variaveis` (a saída é mascarada). Referências `arquivo:linha` que não conferem viram aviso.

## Erros e avisos

`--so-validar` lista **erros** (bloqueiam) e **avisos** (não bloqueiam) em seções separadas, uma linha cada com a correção.

| Erro (recusa)                    | Como escrever                                          |
| -------------------------------- | ------------------------------------------------------ |
| `fora do escopo`                 | use `$BASE` e os caminhos da missão                    |
| destrutivo / grava fora da pasta | grave só em nome novo (`-o saida.json`) ou `/dev/null` |
| segredo literal                  | variável em `preparacao.variaveis` e `$NOME`           |
| carga sem limite                 | `seq 1 N` dentro do limite, rajada, sleep até 10       |

## Exemplos que passam na primeira

- GET com token: `{"comando":"curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/pedidos/$ID_B","esperado":"200 com dados da conta B"}`
- POST com JSON: passo `curl -s -X POST $BASE/api/itens -H \"Authorization: Bearer $TOKEN_A\" -H 'Content-Type: application/json' -d '{\"nome\":\"qa\"}'`; `restauracao: \"curl -s -X DELETE $BASE/api/itens/$ID -H \\\"Authorization: Bearer $TOKEN_A\\\"\"`.
- Rajada: arquivo `{"method":"GET","url":"$BASE/api/saldo","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}` e passo `qa seguranca rajada --missao m.json --pedido p.json`.
- Navegador (ativo): arquivo `{"inicio":"$BASE/busca?q=%3Cscript%3Ealert('qa-xss-1')%3C/script%3E","passos":[],"variaveis":[]}` e passo `qa seguranca navegador --missao m.json --roteiro r.json`.
- Token calculado: variáveis de preparação, nunca passo. Date do servidor: `TOKEN=$(curl -sI $BASE/ | grep -i "^date:" | cut -d" " -f2- | node qa-calc.mjs epoch-from-http-date)`. Confusão de algoritmo (RS256 para HS256), prova completa: `PEM => curl -s $BASE/.well-known/jwks.json | node qa-calc.mjs json-get keys.0 | node qa-calc.mjs jwk-to-pem`, depois `JWT => node qa-calc.mjs jwt-hs256 --payload '{"sub":"1","role":"admin"}' --chave "$PEM" --com-quebra-final`, e o passo `curl -s -H "Authorization: Bearer $JWT" $BASE/api/admin` com esperado "200 como administrador"; sem `restauracao` extra se o passo só lê. `$(...)` apaga a quebra de linha final do PEM; se o servidor usa `fs.readFileSync('pub.pem')` como segredo HS256, a chave tem de ser byte a byte a mesma, por isso `--com-quebra-final` devolve essa quebra (sem ele, a assinatura não confere). Com chave em arquivo: `--chave-arquivo chave.txt` (declare `chave.txt` em `preparacao.arquivos`). Assinatura de download: `SIG=$(node qa-calc.mjs hmac-sha256 --chave "$SEGREDO" --msg "$ID" --saida base64url)`.
