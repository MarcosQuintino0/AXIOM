# 0003 · Versão do pacote e identidade de cada entrega

Estado · Aceita · 2026-12-16

## Contexto

O pacote ainda indicava 0.0.1 depois de várias capacidades novas. Atualizar os mesmos arquivos de versão a cada commit provocaria conflitos entre tarefas paralelas.

## Decisão

A versão do pacote identifica o ciclo e o estágio. O Git identifica cada revisão. O comando de entrega junta os dois sob demanda. Começamos em `0.1.0-dev.1` pelas capacidades de automação, mapa e conhecimento adicionadas desde a tag histórica. O [procedimento de versão](../../governanca/versionamento.md) define quando avançar o ciclo.

## Consequências

Cada merge tem uma identidade reproduzível no histórico. A CLI instalada continua exibindo a versão do pacote. Ao registrar uma medição, inclua o SHA completo e use uma árvore limpa. Um pacote instalado sem Git pode corresponder a várias revisões do mesmo ciclo. Reconsiderar a identificação embutida no pacote se começarmos a distribuir prévias fora do Git.
