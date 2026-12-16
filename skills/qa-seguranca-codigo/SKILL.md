---
name: qa-seguranca-codigo
description: Revisar o código-fonte de um sistema autorizado em busca de falhas de segurança, por classe, com buscas independentes de linguagem e hipóteses a confirmar.
---

# Revisão estática de segurança

**Limites de QA.** Frontend e backend são somente leitura: nunca altere seus arquivos, nem temporariamente. Cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

Fonte somente leitura, dentro de uma missão autorizada ([escopo](../../docs/seguranca/escopo.md)). Comece pelo `mapa.md` de `qa seguranca mapa`. Sem mapa, procure rotas, controladores e middlewares com grep.

1. Leia primeiro os arquivos mais bem pontuados do mapa e depois os que contêm rotas sem controle de acesso detectado. Leia trechos, não arquivos inteiros.
2. Para cada classe, abra a seção correspondente em [classes](references/classes.md) e aplique as perguntas e as buscas.
3. Cada suspeita vira uma hipótese: arquivo e linha, entrada controlada pelo usuário, efeito esperado, teste mínimo seguro.
4. Antes de aceitar, procure a proteção que a anula: parametrização, lista permitida, verificação de dono ou empresa no lugar certo, middleware global. Uma proteção que cobre só alguns caminhos ainda é falha nos outros.
5. Rastreie o dado do ponto de entrada até o ponto sensível, passando por filtros, serializadores e cópias. Verifique todos os caminhos que chegam ao mesmo dado, não só o principal.

Entregue hipóteses para confirmação em [qa-seguranca](../qa-seguranca/SKILL.md). Use `confianca: hipotese` quando não puder testar.
