# Resultado · entrada e prova na investigação funcional

[EXP-0016](../experiments/EXP-0016.md) mediu duas famílias abertas. Na edição, a confirmação imediata podia preceder uma perda. No cancelamento, o saldo podia receber crédito em dobro. Uma reprodução independente verificou controles, vizinhos e efeitos após consolidação. O juiz avaliou os relatos sem os nomes dos braços.

| Execução livre | Alvos | Controles com alerta indevido | Tokens com cache | Tokens por alvo | Mediana |
| --- | --- | --- | --- | --- | --- |
| M | 2/2 | 1/2 | 164.187 | 82.093,5 | 27,60 s |
| B | 2/2 | 0/2 | 269.415 | 134.707,5 | 24,86 s |

Empate nos dois alvos, incluindo o crítico. Uma vantagem de B no controle de cancelamento, com três empates nos veredictos gerais. M afirmou um problema de interface sem regra nem prova suficiente. As quatro sessões de B descobriram a skill e nenhuma carregou seu corpo. O custo por alvo foi 64,1% maior em B. A amostra atingiu o teto de detecção, sem sustentação para atribuir a diferença de alertas à skill.

A descrição alternativa não melhorou a ativação nas dez decisões curtas pareadas. B e C tiveram zero ativações, dez opções discriminantes e duas abstenções adequadas cada. B acertou dez decisões com previsão, C acertou nove e perdeu uma previsão em família crítica. Quatro duplas completas contra três. Consumo de 93.897 e 94.408 tokens respectivamente. Não houve novos alertas, exposição, operações indevidas, casos inconclusivos ou falhas de coleta nos pares. As decisões restritas não mediram novos defeitos.

Encerramos a candidata sem validação natural ou transferência. As 34 sessões, incluindo três sondas técnicas e diagnóstico, consumiram 796.472 tokens. A nova instrumentação é interna. Para repetir o replay, siga o [guia de diagnóstico](../../docs/engenharia/diagnostico-funcional.md). Uma próxima amostra precisa de fontes menos explícitas e prova independente de recebimento antes de atribuir ganhos ao conteúdo.
