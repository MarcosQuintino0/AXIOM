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

- Prova mínima, marcador inofensivo, só contas e dados sintéticos seus: SQL por contagem/ordem ou aritmética (nunca UNION nem tabelas de credenciais); token previsível calculado uma vez, da SUA conta, a partir do `Date` da resposta; arquivo inofensivo (`/etc/hostname`); SSRF só em raiz/health interna; template com `{{7*7}}`; acesso indevido lendo registro de uma segunda conta de teste. Sem força bruta nem laços; corrida com `qa seguranca rajada`.
- Todo id e valor vem de um comando da preparação ou de passo anterior. Sem marcadores (`<id>`, PREENCHA) nem segredo literal: use `$NOME`. Variáveis só nascem em `preparacao.variaveis` (`NOME=valor` em maiúsculas); passos e restauração só as usam. `BASE` e `FONTES` vêm da missão; nomes de ambiente das ferramentas (PATH, `*_PROXY`, `CURL_*`, `NODE_*`) são recusados. Ids de achado só com letras, números, `_`, `-` (sem ponto); nomes de arquivo sem pasta nem `.sh`.
- Comandos permitidos: `curl` (no Windows, o Git Bash; não escreva PowerShell), echo, printf, grep, sed (`s///` ou `Np`), cut, tr, head, tail, sort, uniq, wc, cat, base64, date, sleep (até 10), `node qa-calc.mjs OPERAÇÃO` e `qa seguranca rajada|navegador`. Gramática pequena: comandos simples ligados por `|`, `&&`, `||`, `;`, com aspas simples/duplas, `$NOME`, `${NOME}` e `$(...)`. Recusados: case/if/for/while, `{ }`, subshell, crase, `#`, `\`, heredoc, `&`, `-c`/`-e`, wget, git, jq, `-L`, proxy e leitura fora da pasta (`/etc`, `$HOME`, `..`). Redirecione só para nome novo (`> saida.json`): nunca sobre arquivo declarado, script ou `provas.sh`. O relatório e o `provas.sh` mostram a forma canônica do comando, não o seu texto.
- Você não escreve código executável. Cálculos usam o auxiliar fixo `qa-calc.mjs` (o `provas.sh` e o relatório o trazem): `sha256|sha1|md5`, `hmac-sha256 [--saida base64url]`, `base64-encode|decode`, `base64url-encode|decode`, `jwt-hs256`, `jwk-to-pem` (JWK RSA pública no pipe, devolve o PEM idêntico ao que o Node exporta), `epoch-from-http-date`, `now-epoch`, `json-get CAMINHO` (lê o pipe; substitui o jq), `url-encode`; chaves por `--chave "$VAR"` ou `--chave-arquivo dados.txt`. `arquivos` só guarda dados (`.json`, `.txt`, `.csv`) e pedidos de rajada/roteiros. awk não existe: use `cut -d" " -f2`, `grep -o`, `sort`, `head` ou `json-get`. Cálculo que o auxiliar não faz: deixe o achado `provavel` e explique o cálculo à mão.
- Rajada: seguro até 5 leituras, ativo até `rajada_max`; POST/PUT/PATCH/DELETE exigem ativo. `"modo":"sequencial"` envia n pedidos um após o outro, com os mesmos limites (limite de tentativas, bloqueio de login: 10 senhas erradas na SUA conta de teste até o 429). Navegador: `seguro` só `goto`/`wait` sem payload; `fill`, `click`, `<`, `javascript:` e `alert(` exigem `ativo`. Redirecionamento aberto: marcador `//127.0.0.2:9/qa-redirecionamento`. O relatório mostra passos manuais.
- POST que só lê (login, consulta GraphQL, teste de webhook, busca) usa `restauracao: "ao_final"` quando a missão tem `comando_reset`; é o primeiro caminho a tentar, antes de escrever um curl de desfazer.
- Achado de navegador (XSS, redirecionamento aberto): o passo principal é um `curl` que prova no nível HTTP (o payload sem escape no corpo da resposta, no ponto da injeção; ou o cabeçalho `Location: //127.0.0.2:9/...` do redirecionamento), com `esperado` para vulnerável e corrigido. O passo de navegador vira «confirmação visual» opcional no cartão; achado com só navegador é recusado.
- Resultado longo ou cortado: informe `procure` no passo (texto curto e distintivo); o cartão mostra «Procure por: …».
- Achado só de cabeçalhos defensivos ausentes (CWE-693, 1021) é limitado a gravidade `baixa` pela ferramenta; não gaste justificativa para subir.
- Nunca imprima um segredo: leia-o em uma variável de `preparacao.variaveis` (a saída é mascarada) e use `$VARIAVEL`; passo que imprime `segredo.txt` ou resultado esperado com o valor é recusado.
- Sem `cd`: use `"$FONTES/arquivo"`. Cada opção de grep/sed/head/sort etc. vem de uma lista; opção fora dela é recusada com a lista permitida.
- Prova que muda dados exige `poc.restauracao`: um `curl -X DELETE/PUT/POST` ao próprio sistema, o `comando_reset` da missão (reset imediato e preparação refeita: só quando a mudança quebraria um achado seguinte) ou `"ao_final"` (um único reset no fim do `provas.sh`, o padrão para provas que só leem ou não afetam as demais: login, busca, filtros, `--data-urlencode`). `sem_alteracao_persistente` só vale se nada persiste. Referências `arquivo:linha` em `componentes`/`usos` são conferidas nas fontes; `trecho` opcional deve estar a até 3 linhas.

## Erros comuns do validador

| Mensagem                                     | Como escrever                                               |
| -------------------------------------------- | ----------------------------------------------------------- |
| `variável $X não está definida`              | declare `X` em `preparacao.variaveis` (`X=$(...)`)          |
| `atribuição ... só em preparacao.variaveis`  | nada de `X=1;` em passos: mova para a preparação            |
| `estrutura de controle` / `for`/`if`/`while` | um comando simples por passo; repetir = rajada `sequencial` |
| `\` fora de aspas, crase, `#`                | use aspas e `$(...)`; sem comentários                       |
| `& não é aceito`                             | URL com `&` entre aspas: `"$BASE/a?x=1&y=2"`                |
| `node só roda o auxiliar fixo`               | `node qa-calc.mjs OPERAÇÃO`; sem scripts próprios           |
| `jq` não aceito                              | `... \| node qa-calc.mjs json-get campo.sub`                |
| `não grave em X`                             | saída para nome novo: `-o saida.json`                       |
| `restauracao ... executável`                 | curl que desfaz, `comando_reset` ou `"ao_final"`            |
| `arquivo:linha` não confere                  | confira a linha nas fontes e ponha `trecho`                 |

## Exemplos que passam na primeira

- GET com token: `{"comando":"curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/pedidos/$ID_B","esperado":"200 com dados da conta B"}`
- POST com JSON: passo `curl -s -X POST $BASE/api/itens -H \"Authorization: Bearer $TOKEN_A\" -H 'Content-Type: application/json' -d '{\"nome\":\"qa\"}'`; `restauracao: \"curl -s -X DELETE $BASE/api/itens/$ID -H \\\"Authorization: Bearer $TOKEN_A\\\"\"`.
- Rajada: arquivo `{"method":"GET","url":"$BASE/api/saldo","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}` e passo `qa seguranca rajada --missao m.json --pedido p.json`.
- Navegador (ativo): arquivo `{"inicio":"$BASE/busca?q=%3Cscript%3Ealert('qa-xss-1')%3C/script%3E","passos":[],"variaveis":[]}` e passo `qa seguranca navegador --missao m.json --roteiro r.json`.
- Token calculado: variáveis de preparação, nunca passo. Date do servidor: `TOKEN=$(curl -sI $BASE/ | grep -i "^date:" | cut -d" " -f2- | node qa-calc.mjs epoch-from-http-date)`. Confusão de algoritmo (RS256 para HS256), prova completa: `PEM => curl -s $BASE/.well-known/jwks.json | node qa-calc.mjs json-get keys.0 | node qa-calc.mjs jwk-to-pem`, depois `JWT => node qa-calc.mjs jwt-hs256 --payload '{"sub":"1","role":"admin"}' --chave "$PEM" --com-quebra-final`, e o passo `curl -s -H "Authorization: Bearer $JWT" $BASE/api/admin` com esperado "200 como administrador"; sem `restauracao` extra se o passo só lê. `$(...)` apaga a quebra de linha final do PEM; se o servidor usa `fs.readFileSync('pub.pem')` como segredo HS256, a chave tem de ser byte a byte a mesma, por isso `--com-quebra-final` devolve essa quebra (sem ele, a assinatura não confere). Com chave em arquivo: `--chave-arquivo chave.txt` (declare `chave.txt` em `preparacao.arquivos`). Assinatura de download: `SIG=$(node qa-calc.mjs hmac-sha256 --chave "$SEGREDO" --msg "$ID" --saida base64url)`.
