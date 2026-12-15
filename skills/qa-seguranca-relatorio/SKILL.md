---
name: qa-seguranca-relatorio
description: Registrar achados de segurança em um achados.json compacto, com provas de conceito seguras, e gerar o relatório HTML para leigos pela CLI.
---

# Achados e relatório

**Limites de QA.** Frontend e backend são somente leitura: nunca altere seus arquivos, nem temporariamente. Cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

Escreva só o que é específico de cada falha. A CLI completa o resto com explicações padrão por classe (CWE), gravidade, restauração e glossário, valida e gera o HTML. Nunca escreva HTML.

0. Regras: variáveis em `preparacao` (forma curta `"NOME => comando"`), prova mínima, passos curtos `"comando => esperado"`.
1. Crie `achados.json` conforme [o formato](references/achados.md).
2. Gere: `qa seguranca relatorio --missao m.json --achados achados.json`.
3. Corrija os erros listados e repita. A CLI recusa comandos de prova fora do escopo, destrutivos ou em volume.

Regras de escrita: frases curtas e concretas, sem jargão no `resumo` e no `impacto` (diga quem vê ou faz o quê, com números e exemplos). Mascare segredos nas descrições. Cada prova mostra a falha com o menor número de requisições.

## Prova mínima e segura

Prove cada falha com um marcador inofensivo e somente com contas e dados sintéticos que você criou. A CLI recusa o que foge disto.

- SQL: mudança na contagem ou na ordem das linhas, ou um marcador aritmético. Nunca UNION nem consulta a tabelas de usuários ou credenciais.
- Token previsível: calcule o token da SUA conta de teste e mostre que é igual ao emitido. Nunca teste tokens de outros usuários nem use laços de adivinhação.
- Arquivos: leia um arquivo inofensivo (`/etc/hostname`), nunca segredos ou configuração.
- SSRF: busque a raiz ou o health de um serviço interno, nunca caminhos de credenciais.
- Template ou código: aritmética como `{{7*7}}`.
- Acesso indevido: leia um registro de uma segunda conta de teste criada por você, nunca de pessoas já existentes.
- Sem força bruta nem laços de tentativa. Corrida: `qa seguranca rajada`.
- Toda mudança de estado tem passo de restauração (senha trocada: troque de volta).
- Nada literal de segredo em comando: use variáveis de `preparacao`. Sem marcadores a preencher (`<id>`, PREENCHA): todo valor sai de um comando da preparação ou de um passo anterior.
- Sem `python3 -c`/`node -e`. Scripts em `arquivos` fazem só cálculo local (HMAC, hash, parse de arquivo), sem rede: nada de fetch, http, requests, socket, URL nem import dinâmico, e sem gravar arquivos. Toda ação de rede é curl, rajada ou navegador. Segredo que a prova precisa: leia na hora (`SEGREDO=$(grep -o '...' "$FONTES/arquivo")`) ou de uma variável de preparação; nunca escreva o valor no script. Sem `-L`, proxy, `xargs curl`, `-d @arquivo` fora de `arquivos` nem hosts sem escopo.
- Comandos permitidos (lista fechada): `curl`/`curl.exe` e Invoke-WebRequest/RestMethod, utilitários de texto (echo, grep, sed, awk, cut, tr, head, sort, base64, date, sleep...), `node arquivo`/`python3 arquivo` só para arquivos declarados em `arquivos`, e `qa seguranca rajada|navegador`. Nada de bash -c, eval, wget, git, ssh, heredoc. Redirecione só para nome simples (`> out.json`).
- Sem `jq` (não vem no Git Bash do Windows): extraia campos com grep/sed ou com um `node arquivo.mjs`. Se usar jq, o relatório avisa e mostra a alternativa.
- Rajada: seguro até 5 leituras, ativo até `rajada_max` (padrão 20, máx. 50); POST/PUT/PATCH/DELETE exigem ativo. O relatório mostra primeiro um script Node portátil e, como alternativa, o comando da CLI.
- Lado do cliente: `qa seguranca navegador --missao m.json --roteiro r.json` (roteiro `{"inicio":"$BASE/p?q=...","passos":[{"acao":"fill|click|goto|wait",...}],"variaveis":[]}` em `arquivos`). Navegações fora do escopo são bloqueadas e listadas; diálogos JS provam XSS. Intensidade: `seguro` só `goto`/`wait` sem payload; `fill`, `click` e payloads (`<`, `javascript:`, `alert(`) exigem `ativo`. Para redirecionamento aberto use o marcador `//127.0.0.2:9/qa-redirecionamento`. O relatório mostra passos manuais, não script.
- Todo id vem da preparação ou de um passo anterior; nunca invente um número de registro.
- Token previsível: calcule uma única vez a partir do cabeçalho `Date` da resposta do servidor (ou do horário no link emitido). Sem laços sobre uma janela de tempo.
- Prova que muda dados (POST/PUT/PATCH/DELETE, rajada que cria registros) exige `poc.restauracao` com um passo executável (por exemplo `curl -s -X DELETE $BASE/pedidos/$ID`, ou o `comando_reset` da missão); texto livre é recusado. Sem mudança persistente, use `sem_alteracao_persistente: "motivo"`.
- Termos técnicos (CORS, HttpOnly, Secure, CSRF...): o relatório anexa sozinho uma linha em linguagem simples na primeira ocorrência; escreva normalmente.

## Validar e provar sem retrabalho

1. `qa seguranca relatorio --missao m.json --achados achados.json --so-validar`: lista todos os problemas de uma vez, uma linha cada com a correção. Repita até ficar limpo.
2. Reinicie o laboratório e rode `sh provas.sh` UMA vez (gravado ao lado do HTML na renderização anterior, ou após o passo 3): confirme os resultados esperados. Não escreva scripts avulsos para reexecutar provas.
3. Renderize sem `--so-validar`.

## Exemplos que passam na primeira

- GET com token: `{"comando":"curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/pedidos/$ID_B","esperado":"200 com dados da conta B"}`
- POST com JSON (muda dados, exige restauração executável): passo `curl -s -X POST $BASE/api/itens -H \"Authorization: Bearer $TOKEN_A\" -H 'Content-Type: application/json' -d '{\"nome\":\"qa\"}'`, `restauracao: \"curl -s -X DELETE $BASE/api/itens/$ID -H \\\"Authorization: Bearer $TOKEN_A\\\"\"`.
- Rajada: arquivo `{"method":"GET","url":"$BASE/api/saldo","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}` e passo `qa seguranca rajada --missao m.json --pedido p.json`.
- Navegador (ativo): arquivo `{"inicio":"$BASE/busca?q=%3Cscript%3Ealert('qa-xss-1')%3C/script%3E","passos":[],"variaveis":[]}` e passo `qa seguranca navegador --missao m.json --roteiro r.json`.
- Token calculado localmente: arquivo `token.mjs` com `import { createHmac } from 'node:crypto'` lendo `process.env.SEGREDO` e `process.argv[2]`; segredo vindo de `SEGREDO=$(grep -o "chave=[^;]*" "$FONTES/config.js" | cut -d= -f2)`; passo `TOKEN=$(node token.mjs $ID)`.
