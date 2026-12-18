# 0028 · Chamados locais no acervo

Estado · Proposta · 2026-12-18

## Contexto

Chamados trazem pedidos e revisões que ajudam a investigação, mas não são regras confirmadas. O acervo já trata cada fonte como um conjunto completo, preserva revisões, registra indisponibilidade e aplica revogações e pareceres independentes ([0004](0004-conhecimento.md), [0020](0020-integridade-acervo.md), [0021](0021-revisao-atestada.md)).

## Decisão

Um adaptador tipado lê exportações locais e sintéticas do Zoho Desk por produto e versão e grava pelo `ingestKnowledge` existente. Cada revisão vira um item `ticket` com ID estável. O adaptador soma as revisões anteriores da fonte e rejeita mudança de texto sem número novo. O requisito pedido entra como `claim`, de modo que a divergência com a regra manual aparece em `conflicts`. Falha de leitura vira `unavailable`. A fonte de chamados não aceita itens curados. A consulta `ruleStatus` separa proposta, observação e regra confirmada. Não há CLI, rede nem mudança de política. Detalhes em [chamados locais](../../chamados-locais.md).

## Consequências

A mudança é aditiva (MINOR). Os contratos do acervo ficam como estão. Revogação, vigência e pareceres continuam centralizados. A sincronização periódica de leitura exige nova decisão. Restaurar manualmente uma cópia antiga do banco reverte a política junto, o que fica registrado como limite.
