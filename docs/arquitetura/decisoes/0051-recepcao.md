# 0051 · Atribuir o recebimento ao evento do cliente

Estado · Aceita · 2026-12-20

## Contexto

A [ADR 0050](0050-diagnostico.md) mantém a prova da entrada separada da prova funcional. Se o adaptador relaciona um manual a uma chamada nativa por posição, ele pode perder o conteúdo ou atribuí-lo a outra solicitação. Uma citação no fim do relato não ocorreu necessariamente antes da ação.

## Decisão

Na engenharia, após auditar os eventos, ligar cada retorno ao identificador da solicitação na via de origem. Conservar as vias físicas e emitir uma única observação de corpo na primeira entrega integral. Registrar a citação no evento que a mostrou. Usar a origem lógica encaminhada apenas com prova do encaminhamento.

Verificar o histórico do fluxo por produto em anexo independente. O adaptador deve diferenciar os passos de um lote já submetido de decisões tomadas depois de consultar a orientação. A leitura da orientação não prova que a recomendação determinou a ação. Os contratos de missão, eventos e [capacidades](0027-capacidades-produto.md) continuam iguais.

## Consequências

O produtor deve preservar a ordem e a autorização, autenticar a origem, ligar o hash ao conteúdo esperado e distinguir reentrega de novo despacho. Dados opacos evitam propagar texto de produto. Uma prova da recepção pode coexistir com uma investigação incorreta. A revisão funcional continua independente. Para retornar à coleta anterior, omitir os anexos e manter o histórico original.
