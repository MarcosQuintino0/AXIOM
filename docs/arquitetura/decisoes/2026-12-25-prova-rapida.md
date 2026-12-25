# 2026-12-25-prova-rapida · Prova rápida e hipóteses não comprovadas

Estado · Aceita · 2026-12-25

## Contexto

Em um sistema real, a causa da lentidão foi encontrada, mas quase nada foi comprovado. O teste de carga exigia cerca de 25 minutos por mudança, julgava o ruído pelas chamadas mais lentas mesmo com poucas respostas e não aceitava uma consulta enviada por `POST`. As tentativas sem ganho ficavam só na pasta da missão, e outra análise podia repeti-las.

## Decisão

`comparar --rapido` alterna as duas versões cinco vezes e cronometra poucas chamadas, uma por vez, sem k6. O tempo típico decide, e o ruído vem das próprias rodadas do original. As outras exigências do [ADR 0067](0067-copia-descartavel.md) e do [módulo](../../performance/modulo.md) continuam. As rodadas têm o mesmo formato das de carga, para o relatório conferir as duas com as mesmas regras.

Uma chamada diferente de `GET` pode ser declarada como leitura. A ferramenta confere no banco que ela não gravou.

Toda mudança testada e não comprovada é registrada pela CLI em uma pasta privada do produto, fora dos repositórios, como pede o [ADR 0004](0004-conhecimento.md). O agente consulta a lista antes de tentar algo novo.

## Consequências

Uma melhoria para uma pessoa é comprovada em poucos minutos. A prova rápida não diz nada sobre muitas pessoas ao mesmo tempo, e o chamado avisa isso. O registro diz que uma tentativa não foi comprovada naquele código e volume, e não que ela nunca ajuda. A avaliação cega usa uma pasta vazia em `QA_PERFORMANCE_HOME`.
