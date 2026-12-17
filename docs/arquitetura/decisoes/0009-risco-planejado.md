# 0009 · Compartilhar um risco planejado por referência

Estado · Proposta · 2026-12-17

## Contexto

Uma missão já pode registrar riscos com `plan`. Outra missão da mesma entrega precisa saber qual deles motivou uma verificação. Copiar o plano inteiro para a base duplicaria dados e poderia transformar uma hipótese em expectativa. A [consulta de critério](0008-consulta-criterio.md) confere a decisão e as provas, mas não identifica o trabalho planejado em outra sessão.

## Decisão

Registrar apenas a ligação entre um risco existente e um critério com regra aprovada. Usar uma prévia separada da gravação e a base privada do próprio produto. A escrita exige autorização explícita. Conferir a sessão produtora, a identidade da entrega e o conhecimento vigente. A leitura também exige uma sessão consumidora autorizada para a mesma entrega. Uma sessão cega ou sem declaração explícita de modo assistido não participa.

A chave do registro distingue entrega, missão, sessão, risco, critério e revisão do critério. Uma nova chamada com o mesmo conteúdo recupera o recibo original. Mudanças incompatíveis sob a mesma chave geram conflito. O registro identifica conteúdo por resumo criptográfico. O texto do plano permanece na missão que o produziu.

O vínculo fica em tabela separada das fontes normativas, no SQLite privado. A leitura de uma base antiga não cria a tabela. A criação acontece na transação de escrita. Revogar uma fonte elimina vínculos que perderam a sustentação. Não usar esses eventos para aprovar regras, comprovar execução, conferir cobertura ou confirmar defeitos.

## Consequências

As sessões e o banco têm ciclos de vida distintos. Uma transação no banco não congela os arquivos de uma missão. Verificar o conteúdo na origem durante a consulta e desconsiderar vínculos que perderam validade. Uma sessão ocupada deve ser consultada depois. Não alterar arquivos para forçar a abertura.

A integração é opcional. Sem permissão, manter o fluxo local de planejamento e investigação. Para reverter a adoção, suspender os três comandos de vínculo. Antes de retomar com uma cópia anterior, reconciliar revogações e autorizações atuais. Uma cópia restaurada isoladamente não comprova vigência. Atribuição de identidade e controle físico de acesso continuam a cargo do operador.
