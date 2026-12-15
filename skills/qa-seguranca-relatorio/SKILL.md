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
- `python3 -c`/`node -e` só curtos, de leitura e com a URL literal no escopo; scripts maiores vão em `arquivos`. Sem `-L`, proxy, `xargs curl`, `-d @arquivo` fora de `arquivos` nem hosts sem escopo.
- Rajada: seguro até 5, ativo até `rajada_max` (padrão 20, máx. 50); POST/PUT/PATCH/DELETE exigem ativo.
