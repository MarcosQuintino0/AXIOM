# 2026-12-24-medir-antes-de-consolidar · Decidir pelo resultado antes de dar acabamento

Estado · Aceita · 2026-12-24

## Contexto

Entregas guiadas por benchmark recebiam acabamento e muitos testes antes da medição. Quando o resultado reprovava, código e testes eram refeitos. A suíte responde se cada regra continua valendo, mas não mostra qual entrega reduziu o que a ferramenta encontra. Uma conferência automática de registro reprovado foi descartada, porque dependeria de campos que o próprio autor declara.

## Decisão

Uma entrega que depende de resultado segue o [protocolo de experimentos](../../governanca/experimentos.md): protótipo pequeno, medição e só depois a consolidação. O `npm run termometro` mede casos sintéticos fixos, sem modelo de IA, compara com a referência em `evals/baselines/termometro.json` e, depois de cada merge na develop, com a entrega anterior. Ele avisa e não bloqueia.

## Consequências

Uma hipótese reprovada custa menos, e uma queda de resultado aparece com o nome do caso. O custo é manter os casos e revisar toda mudança na referência. Um caso conhecido pode ser otimizado sem ganho real, por isso o termômetro não substitui a avaliação cega. Rever depois de dez entregas: se ele não tiver apontado nada que a suíte não apontasse, removê-lo.
