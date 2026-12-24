# 0072 · Diagnóstico da prova entregue e decisões em laboratório

Estado · Proposta · 2026-12-24

## Contexto

O [piloto 0071](0071-piloto-conhecimento.md) distingue entrega de leitura.
Para evoluir a busca precisamos saber se a evidência chegou íntegra e onde
se perdeu. O número de linha isolado pode se repetir entre fontes.
Um agente pode acertar a decisão depois de buscar no manual mesmo se o
pacote estiver incompleto. O consumo das tentativas interrompidas também
faz parte do custo do grupo.

## Decisão

Adicionar dois comandos de laboratório, separados da entrada de produto.
O diagnóstico da V10 compara o pacote compacto serializado com o contexto
antes do envio. Confere escopo, metadados, posição, conteúdo, vigência e
vínculos de apoio na visão autorizada. A prova é pontuada com a identidade
do registro na fonte. As alternativas de gabarito, quando necessárias,
são declaradas antes da avaliação pela API de diagnóstico.

A CLI omite números das linhas esperadas e nomes das fontes. O diagnóstico
de desenvolvimento pode guardar a posição interna para o avaliador.
A agregação por grupo recebe só posições anônimas, contagens, estados,
tempo e tokens. O denominador vem de fora, com uma posição única para
cada missão. As duas ferramentas operam por entrada e saída padrão.
Não criar histórico, identificador persistente nem monitoramento de produto.

## Consequências

Impacto MINOR pelas opções adicionais. As consultas já disponíveis e o
padrão da busca seguem intactos. A medição não identifica a intenção
do agente. O resultado depende da validade do gabarito e da instrumentação
de quem forneceu as contagens. Não misturar missões incompletas com
sucessos. Os ensaios experimentais sem promoção ficam no laboratório,
sem mudança na seleção de regras em produção.

Ver [guia de uso](../../engenharia/medicao-conhecimento.md) e
[EXP-0069](../../../evals/experiments/EXP-0069.md).
