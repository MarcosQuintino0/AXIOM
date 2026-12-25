# 2026-12-25-desfechos-conhecimento · Conferir as perdas por tarefa após o lacre

Estado · Proposta · 2026-12-25

## Contexto

Na [avaliação da V28](../../../evals/results/2026-12-25-selecao-conhecimento.md),
dois grupos comprovaram três defeitos cada. Um deles perdeu um defeito
que o outro encontrou. O saldo escondeu a troca. A V29 também teve
tentativas sem resposta mesmo após executar a operação.

## Decisão

Acrescentar uma verificação opcional após o [lacre](2026-12-25-afericao-conhecimento.md).
O modo de engenharia `--outcomes` recebe do corretor o lote, o resumo
criptográfico fixado no fechamento e uma avaliação por recibo, inclusive
quando não houve entrega. Calcular perdas por par antes de totalizar.
Separar o que estava disponível na pesquisa do que o agente executou,
concluiu, citou e justificou. Nunca imprimir avaliações individuais.

## Consequências

Os dados individuais ficam no ambiente do corretor. O executor não recebe
a entrada desse comando. O lacre permite conferir a correspondência das
entregas com uma referência mantida separadamente. Não comprova a correção
dos juízos, a identidade de quem forneceu o resumo ou a independência
entre ambientes. O corretor responde pelas classificações e pela igualdade
dos cenários. A verificação não substitui a análise de custo, tamanho da
amostra, repetição nem os critérios de promoção. Os modos existentes e
o comportamento dos agentes permanecem iguais.
