# 0046 · Conferir eventos sem alterar o histórico de missões

Estado · Aceita · 2026-12-19

## Contexto

O histórico da [ADR 0044](0044-auditoria.md) já atribui consumo a etapas. Um turno pode conter várias leituras sem que o cliente divulgue o custo de cada uma. Somar chamadas ao total do turno duplica o débito.

## Decisão

A engenharia pode entregar a [auditEvents](../../../scripts/observatory/missions/events.ts) um lote separado de eventos e uma tentativa já validada. A identidade inclui braço, ambiente e revisão. Somente raízes contribuem para o consumo. Uma perda de transporte suspende o uso do lote. O registro original continua sendo a fonte de custos. A comparação por etapa mostra divergências e lacunas.

## Consequências

Não há coletor remoto ou alteração no pacote de uso. Validar e serializar os eventos custa tempo e espaço. Identificadores opacos não garantem a procedência ou a privacidade do conteúdo. O adaptador local confere a origem, remove dados sensíveis e preserva a prova separadamente. Para reverter, deixe de fornecer eventos. Consulte o [roteiro](../../engenharia/eventos.md).
