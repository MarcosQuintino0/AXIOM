# Eventos e ensaio de autonomia

O módulo `src/modules/product/events.ts` transforma chamados, merges e falhas em recomendações. Ele também simula uma fila com limites. Não faz I/O, não usa contas e não grava fora da memória. O único callback chamado é o relógio injetado. Getters das entradas podem rodar durante a validação. A decisão está no [ADR 0031](arquitetura/decisoes/0031-eventos-autonomia.md).

## Fase B · Recomendações

`recommendEvents(eventos, { product, version })` valida cada evento em tempo de execução e processa a lista na ordem de chegada.

| Situação | Resultado |
| --- | --- |
| Evento válido do mesmo produto e versão, com sequência crescente | Uma recomendação com origem, motivo, custo e `execution: 'none'` |
| Mesmo `id` ou mesma mudança (`change`) já recomendada | Excluído como `duplicate` |
| Sequência menor ou igual à última aceita | Excluído como `out-of-order` |
| Outro produto ou outra versão | Excluído como `out-of-scope` |
| Campo ausente, tipo errado, custo negativo, não finito ou acima de 1.000.000 | Excluído como `invalid` |

O relatório traz `recommendations`, `excluded` e `actions`. Em `actions`, `triggered` e `externalWrites` são sempre zero. Propriedades extras dos eventos, inclusive funções, não são copiadas nem chamadas.

## Fase C · Ensaio com limites

A ativação real fica fora deste módulo. O ensaio só começa depois da fase B: `createRehearsal(relatório)` aceita apenas um relatório devolvido por `recommendEvents` e lança `TypeError` para qualquer outro objeto, inclusive cópias. Cada tarefa precisa apontar, em `eventId`, para uma recomendação desse relatório e pertencer ao mesmo produto e versão.

A única permissão aceita é a leitura do laboratório local (`operation: 'lab-read'`, `target: 'lab'`) para uma missão, um produto e uma versão, com janela `grantedAt` a `expiresAt` e orçamento. O relógio é injetado em milissegundos e precisa ser inteiro, não negativo e não regressivo.

`runQueue(política, itens, relógio, estado)` avalia cada item em ordem. Itens são validados em tempo de execução: qualquer formato desconhecido vira `invalid-task`, e um item `shutdown` sempre desliga. Uma tarefa iniciada só gera o registro `started` e soma o custo ao gasto acumulado. Os valores são comparados em milionésimos inteiros, então `0,1 + 0,2` cabe em um orçamento de `0,3`.

O estado só é aceito se tiver sido criado pelo próprio módulo (`createRehearsal`, `submit`, `runQueue` ou `revertToRecommendations`). Um estado copiado ou alterado, por exemplo com `spent` negativo, recebe `invalid-state` em `decide` e `TypeError` nas demais funções.

### Matriz de permissões

| Condição, na ordem avaliada | Decisão |
| --- | --- |
| Estado não criado pelo módulo | `invalid-state` |
| Ensaio revertido para recomendações | `recommend-only` |
| Desligamento já registrado | `shut-down` |
| Política ausente | `no-policy` |
| Política malformada ou com operação diferente de leitura de laboratório | `invalid-policy` |
| Relógio com erro, fracionário, negativo ou regressivo | `clock-invalid` |
| Item ou tarefa malformada, inclusive sem `eventId` | `invalid-task` |
| `eventId` fora das recomendações do relatório | `not-recommended` |
| Antes de `grantedAt` | `not-yet-valid` |
| A partir de `expiresAt` | `expired` |
| Outra missão, ou produto e versão diferentes da política ou do relatório | `out-of-scope` |
| Operação ou alvo diferente do concedido | `not-permitted` |
| Tarefa já iniciada | `duplicate` |
| Gasto acumulado mais o custo acima do orçamento | `budget-exhausted` |
| Nenhuma das anteriores | `started` |

### Desligamento e retorno

Um item `{ type: 'shutdown', reason }` registra a interrupção e bloqueia os disparos seguintes, inclusive depois de um retorno. `revertToRecommendations` volta ao modo de recomendações e acrescenta `reverted` ao histórico sem apagar entradas. `summarize` devolve a matriz de decisões, o número de tarefas iniciadas e o registro de interrupções.

## Limites

- O ensaio não autoriza a execução real. Uma ativação futura exige outra decisão e autorização própria.
- O estado vive só em memória. Persistir o histórico exige outra decisão.
- A vinculação à fase B vale dentro do mesmo processo. Um relatório serializado e lido de volta não abre um ensaio.
- A deduplicação usa o `id` e o texto exato de `change`, sem normalizar espaços nem maiúsculas. Ela não reconhece a mesma mudança descrita de outra forma.
- `triggered` e `externalWrites` são zero por construção. Os testes confirmam com espiões que nenhuma função das entradas é chamada e que o relógio roda uma vez por item.

Cada transição consome o estado anterior. O mesmo relatório pode iniciar outro ensaio independente. Os limites valem por ensaio local, sem autorização para ações reais.

O primeiro início fixa a política durante o ensaio. Cada tarefa tem um ID distinto e uma recomendação pode justificar mais de uma tarefa. Custos são arredondados ao milionésimo. Use entradas JSON simples.

Para autorizar cada início e contabilizar o gasto, o simulador usa o maior custo entre a tarefa e a recomendação associada. A estimativa da recomendação é o piso por tarefa, inclusive quando outra tarefa tem um ID diferente. Uma tarefa só é gratuita se os dois valores forem zero na precisão de milionésimos do ensaio.
