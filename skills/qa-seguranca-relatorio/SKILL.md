---
name: qa-seguranca-relatorio
description: Registrar achados de segurança em um achados.json compacto, com provas de conceito seguras, e gerar o relatório HTML para leigos pela CLI.
---

# Achados e relatório

**Limites de QA.** Frontend e backend são somente leitura: nunca altere seus arquivos, nem temporariamente. Cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

Escreva só o que é específico de cada falha. A CLI completa o resto com explicações padrão por classe (CWE), gravidade, restauração e glossário, valida e gera o HTML. Nunca escreva HTML.

1. Crie `achados.json` conforme [o formato](references/achados.md).
2. Gere: `qa seguranca relatorio --missao m.json --achados achados.json`.
3. Corrija os erros listados e repita. A CLI recusa comandos de prova fora do escopo, destrutivos ou em volume.

Regras de escrita: frases curtas e concretas, sem jargão no `resumo` e no `impacto` (diga quem vê ou faz o quê, com números e exemplos). Mascare segredos (só o começo). Use dados e contas de teste criados por você. Cada prova mostra a falha com o menor número de requisições e desfaz o que criou.
