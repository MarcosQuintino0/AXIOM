# Resultado · reserva de cota para descoberta em `qa explore`

[EXP-0019](../experiments/EXP-0019.md) rejeitou a candidata B de seleção. A mudança foi revertida e o padrão foi mantido. Referência A com o padrão de redução, Z com `maxShrinkRuns: 0` e Z2 com `maxShrinkRuns: 2`. Protocolo, corpus sintético e gabarito congelados antes da candidata, com `freeze --verify` sem divergências.

| Confirmação simulada, soma de dois blocos | A | B | Z | Z2 |
| --- | --- | --- | --- | --- |
| Famílias R1 (primária, 10 execuções) | 16 | 16 | 16 | 16 |
| Famílias R2 (16 execuções) | 18 | 22 | 22 | 20 |
| Famílias R3 (24 execuções) | 22 | 22 | 22 | 22 |
| Reduções úteis R1 | 0 | 0 | 0 | 0 |
| Reduções úteis R2 | 8 | 0 | 0 | 5 |
| Reduções úteis R3 | 10 | 0 | 0 | 5 |
| Reduções úteis R1 a R3 | 18 | 0 | 0 | 10 |

As contagens somam os dois blocos de semente de cada braço. Não são famílias únicas. A R1 real repetiu os números da simulação em todos os braços. O líquido de B sobre A na R1 foi zero, abaixo da meta de dois. Sem perdas, falsos alertas, regressões de controle, erros ou divergências entre simulação e execução real. Execuções e passos de B ficaram em até 101% de A.

Fora da confirmação, a fumaça R1 teve 2 reduções úteis em A e 0 em B. No ajuste, A teve 5, 5 e 5, e B teve 0, 3 e 5.

No conjunto de confirmação, B se comportou como Z: mesmas famílias e nenhuma redução útil. O ganho de B em R2 coincide com o de Z e custa todas as reduções. Antes de mudar a seleção do motor, exija vantagem sobre a configuração existente no mesmo protocolo.

Limites: corpus sintético pequeno e conhecido pelo pesquisador, uma semente por bloco e R2 e R3 do aceite apenas simuladas. Dados brutos e gabaritos ficam fora do repositório.
