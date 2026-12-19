# 0048 · Separar elegibilidade, entrega e despacho

Estado · Aceita · 2026-12-19

## Contexto

A [reconciliação](0047-reconciliacao.md) confere eventos e contadores. Ainda precisamos saber se um texto podia ser usado e se chegou sem alteração. Uma resposta correta também pode vir de uma operação fora dos limites da tentativa.

## Decisão

Em engenharia, reconstruir a visão autorizada antes da ordenação e rejeitar índice obsoleto. Manter o alvo do avaliador fora do adaptador. Conferir bytes do receptor contra o recibo do emissor e impedir repetição na retomada. Reservar ações fechadas antes do executor. Manter a autorização do cliente e a persistência serial sob responsabilidade do chamador.

## Consequências

O [laboratório](../../engenharia/retomada-3-1.md) ganha provas separadas de busca, entrega e despacho. Reconstruir a visão tem custo linear ou maior. A identidade do índice não autentica o emissor. A avaliação de engenharia não modifica o contrato de missões nem instala busca operacional. Rever antes de compartilhar um índice entre sessões ou integrar um cliente real.
