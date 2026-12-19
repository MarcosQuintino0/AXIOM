# 0031 · Recomendações por evento e ensaio de autonomia

Estado · Proposta · 2026-12-18

## Contexto

Chamados, merges e falhas podem indicar o que investigar. Disparar testes a partir deles abriria uma via de execução sem autorização por missão e permitiria que eventos repetidos, fora de ordem ou de outro produto gerassem ações. Executar diretamente foi descartado. Recomendar primeiro e ensaiar os limites em simulação mantém a autorização com o operador.

## Decisão

O módulo `src/modules/product/events.ts` é puro e sem I/O. Na fase B, `recommendEvents` gera no máximo uma recomendação por mudança válida, com origem, motivo e custo, e nunca executa nada. Na fase C, `runQueue` só simula. O ensaio só abre a partir de um relatório devolvido por `recommendEvents`, e cada tarefa precisa apontar para uma recomendação dele. O módulo só aceita estados que ele mesmo criou. A política é avaliada antes do relógio e da tarefa. A única permissão aceita é a leitura do laboratório para uma missão, um produto e uma versão, dentro de uma janela de tempo e de um orçamento acumulado, comparado em milionésimos inteiros. Itens e estados são validados em tempo de execução. O relógio é injetado e é o único callback chamado. O desligamento bloqueia novos disparos, e o retorno às recomendações preserva o histórico. Os detalhes estão em [eventos](../../eventos.md).

## Consequências

A adição é compatível (MINOR) e não altera contratos existentes. Os testes `tests/unit/product-events.test.ts` cobrem duplicação, ordem, escopo, política ausente ou inválida, ordem de avaliação, vínculo com a fase B, estado forjado, itens malformados, decimais, expiração, orçamento, relógio, desligamento durante a fila e depois do retorno, e espiões que confirmam que nada é executado. A vinculação à fase B vale só dentro do processo. A ativação real e a persistência do histórico ficam fora desta decisão e exigem outro ADR e autorização explícita. Reavaliar a deduplicação textual se eventos reais descreverem a mesma mudança de formas diferentes.

Para autorizar cada início e contabilizar o gasto, o simulador usa o maior custo entre a tarefa e a recomendação associada. A estimativa da recomendação é o piso por tarefa, inclusive quando outra tarefa tem um ID diferente. Uma tarefa só é gratuita se os dois valores forem zero na precisão de milionésimos do ensaio.
