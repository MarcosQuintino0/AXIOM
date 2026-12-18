# 0028 · Chamados locais no acervo

Estado · Proposta · 2026-12-18

## Contexto

Chamados trazem pedidos e revisões que ajudam a investigação, mas não são regras confirmadas. O acervo já trata cada fonte como um conjunto completo, preserva revisões, registra indisponibilidade e aplica revogações e pareceres independentes ([0004](0004-conhecimento.md), [0020](0020-integridade-acervo.md), [0021](0021-revisao-atestada.md)).

## Decisão

Um adaptador tipado lê exportações locais e sintéticas do Zoho Desk por produto e versão. Cada revisão vira um item `ticket` com ID estável. O adaptador grava por `amendKnowledge`, nova função aditiva do acervo, que lê o estado atual e aplica o lote planejado na mesma transação de escrita usada pelo `ingestKnowledge`. Dentro dessa transação, o adaptador soma as revisões anteriores da fonte e rejeita mudança de texto sem número novo. Escritas concorrentes não perdem revisões. `expectedRevision` não foi usado porque trata fontes sem `lineId` como manuais. O requisito pedido entra como `claim`, de modo que a divergência com a regra manual aparece em `conflicts`. Falha de leitura vira `unavailable`. O adaptador recusa operar sobre uma fonte com itens curados. O `ingestKnowledge` genérico continua aceitando esses itens. A consulta `ruleStatus` separa proposta, observação, regra confirmada e regra disputada, que pode ter refutação ou valor rival. Ela também devolve refutações, regras desatualizadas e conflitos da chave. Não há CLI, rede nem mudança de política. Detalhes em [chamados locais](../../chamados-locais.md).

## Consequências

A mudança é aditiva (MINOR). Os contratos do acervo ficam como estão; `amendKnowledge` só acrescenta uma entrada que reaproveita a transação e as verificações existentes. Uma escrita concorrente que exceda a espera da trava falha sem gravar e deve ser repetida. Um parecer acompanha o conteúdo revisado. Uma fonte com registros ocultos pela vigência não pode ser substituída pelo adaptador. Revogação, vigência e pareceres continuam centralizados. A sincronização periódica de leitura exige nova decisão. Restaurar manualmente uma cópia antiga do banco reverte a política junto, o que fica registrado como limite.
