# 2026-12-24-medir-antes-de-consolidar · Decidir pelo resultado antes de dar acabamento

Estado · Aceita · 2026-12-24

## Contexto

Entregas guiadas por benchmark recebiam acabamento e muitos testes antes da medição. Quando o resultado reprovava, código e testes eram refeitos.

Foi medida e descartada uma alternativa complementar, um termômetro determinístico que contava acertos em casos sintéticos fixos depois de cada merge. Ele quase não apontou o que a suíte não apontasse, e o total da busca variava só com a ordem das tentativas, como mostra o [registro](../../../evals/experiments/2026-12-25-termometro-deterministico.md). Uma conferência automática de registro reprovado também foi descartada, porque dependeria de campos que o próprio autor declara.

## Decisão

Uma entrega que depende de resultado, ou que muda o comportamento de descoberta, segue o [protocolo de experimentos](../../governanca/experimentos.md): meta e regra de parada antes, protótipo pequeno com as travas de segurança passando, medição e só depois a consolidação. A branch do que não passa não é integrada: entra na develop só um registro curto e, quando houver, o teste de uma lacuna real que a medição revelou.

## Consequências

Uma hipótese reprovada custa menos. O custo é escrever a meta antes e repetir a medição antes de mudar a arquitetura. A regra depende de revisão, sem conferência automática. Rever se o retrabalho depois de benchmark continuar.
