# O que mudou ao conferir as fronteiras?

Mantivemos a orientação de planejamento de 7d64414. A última candidata recuperou um caso em doze, abaixo dos dois exigidos no ensaio. Uma questão para o próximo estudo é separar a cobertura das entradas da validade das conclusões.

## Comparações abertas

Os [três ensaios](../experiments/EXP-0007.md) usaram pedidos sintéticos diferentes entre rodadas. Cada célula mostra referência e candidata, nessa ordem. O consumo é a soma dos tokens de saída dos planejadores. O tempo soma as durações das sessões em segundos e inclui espera local. Nenhuma variante perdeu um caso acertado pela referência segundo a conferência final.

| Instrução avaliada | Acertos | Tokens de saída | Segundos |
| --- | --- | --- | --- |
| Sentido da regra e valores vizinhos | 7/8 e 7/8 | 5.355 e 6.473 | 46,3 e 55,8 |
| Conferir entradas e o sentido da regra | 8/12 e 10/12 | 12.643 e 11.224 | 109,4 e 94,5 |
| Conferir apenas as fronteiras | 11/12 e 12/12 | 15.806 e 12.803 | 125,7 e 101,9 |

Na primeira rodada faltou a mesma entrada nas duas versões. Na segunda, a candidata recuperou dois casos de fronteira. Os dois avaliadores divergiram sobre a interpretação de permissões. A conferência aplicou aos dois braços o mesmo critério conservador. Declarar uma operação permitida sem que a fonte a autorize, ou atribuir uma causa sem evidência, invalida o caso mesmo quando outra parte do plano reconhece a dúvida. Permaneceram duas falhas de interpretação em cada braço. O ganho agregado motivou a comparação isolada.

Na última rodada os dois avaliadores concordaram nos 24 julgamentos. O único caso recuperado continha uma conclusão que contradizia a própria ressalva do plano original. A diferença não demonstra que a orientação reduziu omissões de entradas.

## Limites

Sonnet 5.5, esforço alto solicitado, uma geração por braço em cada bloco, sessões separadas e ordem das respostas embaralhada para a correção. Um avaliador na primeira rodada e dois nas seguintes, do mesmo modelo. As falhas de interpretação são previsões de planos. Não medimos falsos positivos de relatos, descoberta de defeitos, custo financeiro ou transferência para sistemas reais. Não somar as rodadas como se medissem uma única intervenção. A reserva cega permaneceu fechada.
