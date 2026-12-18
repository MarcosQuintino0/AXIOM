# Eventos e ensaio de autonomia

O módulo `src/modules/product/events.ts` transforma chamados, merges e falhas em recomendações. Ele também simula uma fila com limites. Não faz I/O, não executa callbacks, não usa contas e não grava fora da memória. A decisão está no [ADR 0031](arquitetura/decisoes/0031-eventos-autonomia.md).

## Fase B · Recomendações

`recommendEvents(eventos, { product, version })` valida cada evento em tempo de execução e processa a lista na ordem de chegada.

| Situação | Resultado |
| --- | --- |
| Evento válido do mesmo produto e versão, com sequência crescente | Uma recomendação com origem, motivo, custo e `execution: 'none'` |
| Mesmo `id` ou mesma mudança (`change`) já recomendada | Excluído como `duplicate` |
| Sequência menor ou igual à última aceita | Excluído como `out-of-order` |
| Outro produto ou outra versão | Excluído como `out-of-scope` |
| Campo ausente, tipo errado, custo negativo ou não finito | Excluído como `invalid` |

O relatório traz `recommendations`, `excluded` e `actions`. Em `actions`, `triggered` e `externalWrites` são sempre zero.

## Fase C · Ensaio com limites

A ativação real fica fora deste módulo. O ensaio só começa depois da fase B e aceita uma única forma de permissão: leitura do laboratório local (`operation: 'lab-read'`, `target: 'lab'`) para uma missão, um produto e uma versão, com janela `grantedAt` a `expiresAt` e orçamento. O relógio é injetado em milissegundos e precisa ser inteiro e não regressivo.

`runQueue(política, itens, relógio)` avalia cada item em ordem. Uma tarefa iniciada só gera o registro `started` e soma o custo ao gasto acumulado.

### Matriz de permissões

| Condição, na ordem avaliada | Decisão |
| --- | --- |
| Ensaio revertido para recomendações | `recommend-only` |
| Desligamento já registrado | `shut-down` |
| Política ausente | `no-policy` |
| Política malformada ou com operação diferente de leitura de laboratório | `invalid-policy` |
| Relógio com erro, fracionário ou regressivo | `clock-invalid` |
| Tarefa malformada | `invalid-task` |
| Antes de `grantedAt` | `not-yet-valid` |
| A partir de `expiresAt` | `expired` |
| Outra missão, produto ou versão | `out-of-scope` |
| Operação ou alvo diferente do concedido | `not-permitted` |
| Tarefa já iniciada | `duplicate` |
| Gasto acumulado mais o custo acima do orçamento | `budget-exhausted` |
| Nenhuma das anteriores | `started` |

### Desligamento e retorno

Um item `{ type: 'shutdown', reason }` registra a interrupção e bloqueia os disparos seguintes. `revertToRecommendations` volta ao modo de recomendações e acrescenta `reverted` ao histórico sem apagar entradas. `summarize` devolve a matriz de decisões, o número de tarefas iniciadas e o registro de interrupções.

## Limites

- O ensaio não autoriza a execução real. Uma ativação futura exige outra decisão e autorização própria.
- O estado vive só em memória. Persistir o histórico exige outra decisão.
- A deduplicação usa o `id` e o texto de `change` informados. Ela não reconhece a mesma mudança descrita de outra forma.
