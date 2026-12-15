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
- Comandos permitidos: `curl` (no Windows, o Git Bash; não escreva PowerShell), utilitários de texto (echo, grep, sed, awk, cut, tr, head, sort, base64, date, sleep), `node x.mjs|.cjs|.js` e `python3 x.py` só com arquivos de `arquivos`, e `qa seguranca rajada|navegador`. Gramática pequena: comandos simples ligados por `|`, `&&`, `||`, `;`, com aspas simples/duplas e `$NOME`/`$(...)`. Sem case/if/for/while, `{ }`, subshell, crase, `#`, `\`, heredoc, `&`, `-c`/`-e`, bash -c, eval, wget, git, `-L`, proxy. Redirecione só para nome simples (`> out.json`). O relatório e o `provas.sh` mostram a forma canônica do comando, não o seu texto. Sem `jq`: use grep/sed ou um `.mjs`.
- Scripts em `arquivos` fazem só cálculo local (HMAC, hash, parse): sem rede, processos nem gravação. Só importam hashlib/hmac/base64/json/re/time/datetime/math/struct/uuid (python) ou node:crypto/buffer/util/path e `readFileSync` (node). Segredo que a prova precisa: variável de preparação lida de `$FONTES`; nunca escrito no script (o validador recusa e o relatório mascara).
- Rajada: seguro até 5 leituras, ativo até `rajada_max`; POST/PUT/PATCH/DELETE exigem ativo. Navegador: `seguro` só `goto`/`wait` sem payload; `fill`, `click`, `<`, `javascript:` e `alert(` exigem `ativo`. Redirecionamento aberto: marcador `//127.0.0.2:9/qa-redirecionamento`. O relatório mostra passos manuais para o leitor.
- Prova que muda dados exige `poc.restauracao` com passo executável: um `curl -X DELETE/PUT/POST` ao próprio sistema ou o `comando_reset` da missão. Texto livre e `sem_alteracao_persistente` são recusados quando a prova muda dados; o segundo só vale se nada persiste. Login e criação de sessão não precisam de restauração.

## Exemplos que passam na primeira

- GET com token: `{"comando":"curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/pedidos/$ID_B","esperado":"200 com dados da conta B"}`
- POST com JSON: passo `curl -s -X POST $BASE/api/itens -H \"Authorization: Bearer $TOKEN_A\" -H 'Content-Type: application/json' -d '{\"nome\":\"qa\"}'`; `restauracao: \"curl -s -X DELETE $BASE/api/itens/$ID -H \\\"Authorization: Bearer $TOKEN_A\\\"\"`.
- Rajada: arquivo `{"method":"GET","url":"$BASE/api/saldo","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}` e passo `qa seguranca rajada --missao m.json --pedido p.json`.
- Navegador (ativo): arquivo `{"inicio":"$BASE/busca?q=%3Cscript%3Ealert('qa-xss-1')%3C/script%3E","passos":[],"variaveis":[]}` e passo `qa seguranca navegador --missao m.json --roteiro r.json`.
- Token local: `preparacao.arquivos` com `token.mjs` (`import { createHmac } from 'node:crypto'`, lendo `process.env.SEGREDO` e `process.argv[2]`) e `preparacao.variaveis` `SEGREDO` = `SEGREDO=$(grep -o "chave=[^;]*" "$FONTES/config.js" | cut -d= -f2)` e `TOKEN` = `TOKEN=$(node token.mjs $ID)`; o passo usa `$TOKEN`.
