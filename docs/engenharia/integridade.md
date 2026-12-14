# Integridade de testes e componentes

Execute `npm run lint:integrity` na raiz do QA Intelligence. O comando lê os arquivos de trabalho, inclusive arquivos novos, e grava `artifacts/engineering/integrity.json`. O relatório contém a base Git usada em `base`, a classificação da mudança em `fix`, bloqueios em `errors` e avisos em `warnings`. Um bloqueio encerra o comando com código 1.

## O que impede a integração

| Sinal | Ação esperada |
| --- | --- |
| Marcador `QA_SCAFFOLD_INCOMPLETE` em arquivo de `src/` ou `skills/` | Termine o componente gerado, verifique os contratos e só então retire o marcador. |
| Teste ou suíte de `node:test` com `skip`, `todo` ou `only`, ou contexto com `runOnly` ativo | Restaure a cobertura prevista. Corrija a dependência do ambiente quando necessário. |
| Correção sem uma asserção de regressão nova ou alterada | Exercite o comportamento em um arquivo `tests/**/*.test.ts` e verifique o resultado observado. |
| Remoção de teste ou perda detectável de asserção sem substituição justificada | Confira a [preservação das asserções](integridade-testes.md) e apresente o teste substituto e a justificativa. |
| SHA explícito inválido ou indisponível | Confira a referência local e o histórico disponível no checkout da CI. |

A análise lê a árvore sintática de TypeScript nos arquivos JavaScript e TypeScript de `tests/`. Reconhece imports ESM de `node:test`, aliases locais simples, `it`, `describe`, `suite`, opções literais e o contexto de uma função definida na chamada do teste. Valores de opção dinâmicos como `skip: condition` bloqueiam quando a opção é visível. O literal `false` desativa o sinalizador. Menções em comentários e strings não desativam testes.

## Como a comparação funciona

O comando usa `QA_BASE_SHA` com os 40 dígitos hexadecimais do commit base do PR. Sem essa variável, tenta o ancestral comum de `HEAD` e `origin/develop`. Se não encontrar essa base local, mantém as verificações independentes de Git e emite um aviso. Em uma correção a falta de base bloqueia a comparação.

A identificação de uma correção considera a branch de origem em `GITHUB_HEAD_REF` ou a branch local e os títulos dos commits da mudança, excluindo merges. A decisão independe de edições posteriores no título do PR. São exemplos `codex/fix/total`, `fix(invoice): round totals` e `Corrige o total da fatura`. A regra também reconhece os prefixos de branch `hotfix/` e `bugfix/`, com ou sem `codex/`.

O controle compara o conjunto de asserções nos testes modificados, novos e removidos. Usa o método e até os dois primeiros argumentos impressos pela árvore sintática. Para `assert.ok` e `assert(...)`, considera somente comparações binárias no primeiro argumento. Ignora verificações de mera presença, `assert.fail`, comparações entre dois literais simples ou entre expressões textualmente idênticas. Mudar apenas o nome do teste, copiar uma asserção já presente nos arquivos comparados ou ajustar a mensagem de `assert.equal` não comprova regressão.

Para um erro de totalização, capture o total calculado pela interface real do módulo e compare com o valor esperado pela regra. Um exemplo de asserção é `assert.equal(invoice.total, 1280)`. A verificação `assert.ok(invoice.total)` aceitaria outros valores positivos. Na revisão, mostre a falha anterior e a aprovação após a correção conforme os [critérios de integração](../governanca/qualidade.md).

## Como revisar os avisos

O controle agrupa as verificações por arquivo e título do teste, incluindo títulos de suítes. Reúne chamadas fora de funções de teste reconhecidas em um grupo de auxiliares por arquivo. Emite um aviso quando a quantidade total de asserções cai. Se a quantidade se mantém ou cresce, avisa quando diminui o número de verificações específicas. Estas usam um método diferente de `ok`, pelo menos dois argumentos e uma comparação considerada válida pelo critério acima. Um teste vizinho maior não compensa a perda.

Uma renomeação, uma mudança de arquivo ou a extração de um auxiliar pode gerar aviso mesmo quando a cobertura se mantém. Confira se a nova versão ainda rejeita os mesmos contraexemplos. Restaure as verificações perdidas. Em uma refatoração equivalente, siga o [procedimento de revisão](integridade-testes.md) e documente a equivalência no PR.

## Limites

A análise estática não executa testes. Uma asserção diferente pode cobrir outro comportamento. Parâmetros de uma função auxiliar, imports dinâmicos, reexportações, propriedades computadas dinamicamente e funções de teste referenciadas pelo nome podem escapar da análise. A contagem também pode agrupar vários casos com o mesmo título. Mudar uma expectativa de negócio para outra com a mesma estrutura exige revisão humana.

Use `node --import tsx --test tests/contracts/integrity.test.ts` para verificar o controle com entradas sintéticas. Mantenha a suíte completa e a revisão independente previstas nos [padrões de engenharia](padroes.md).
