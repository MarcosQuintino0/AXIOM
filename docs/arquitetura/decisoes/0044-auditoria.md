# 0044 · Auditoria de missões e referência explícita

Estado · Aceita · 2026-12-19

## Contexto

Em [EXP-0010](../../../evals/results/coordenacao-20261219.md), um coletor externo ignorou dois vereditos válidos. O [histórico de missão](0036-historico.md) preserva tentativas, mas só conhece o veredito recebido. A comparação adjacente ainda permite interpretar uma mudança em D contra C quando o estudo pediu B. Esse era um risco distinto do erro de leitura.

## Decisão

Manter o formato de tentativa. Antes de pontuar, o avaliador de engenharia pode usar um lote efêmero versionado e uma lista esperada de IDs para validar e extrair os textos. Qualquer ambiguidade suspende a classificação do lote. A área valida os valores, a identidade das provas e a fonte independente. O rastreio compara estados normalizados e explicita a primeira divergência observável ou a falta de informação. A aplicação continua sem dependência do avaliador.

Usar uma referência explícita opcional no relatório e no painel existentes. Para cada série, exigir um só braço com o nome pedido. Preservar o comportamento adjacente sem esse argumento. Os campos de detalhe e comparação no relatório são aditivos. O grupo por família serve à navegação, sem agregar séries.

## Consequências

Um cliente pode receber um estado correto e redigir uma conclusão errada. A leitura semântica e a conferência da fonte continuam necessárias. Os detalhes aumentam o tamanho do painel privado. Publique apenas identificadores e resultados sanitizados. Para reverter, retire o argumento de referência e desative o adaptador de lote, preservando os originais. Para remover a mudança, reverta por PR e regenere a visualização. Consulte o [exercício de extensão](../../engenharia/avaliadores.md).
