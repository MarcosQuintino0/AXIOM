# 0060 · Leitura conjunta de fontes curtas

Estado · Aceita · 2026-12-22

## Contexto

Na [conexão local](0059-cliente-investigacao.md), cada leitura individual volta a validar a missão e registrar uma operação. Quando o cliente já conhece várias fontes curtas, pode pedir todos os textos sem escolher um termo de busca. No [EXP-0064](../../../evals/results/relevancia-descoberta.md), o kit atendeu 108 leituras em 24 sessões.

## Decisão

Estender a operação MCP `read` com uma lista opcional `also`. Manter a leitura individual e o catálogo de permissões. Na [forma conjunta](../../cliente-investigacao.md#ler-documentos-curtos-em-conjunto), exigir arquivos inteiros que caibam nos limites de uma leitura. Validar os caminhos declarados e distintos antes de ler. Fazer as leituras sob a mesma trava da sessão, esperar todas terminarem e preservar a ordem do pedido. Em caso de falha, devolver um erro único sem conteúdo parcial.

O cliente escolhe os arquivos. Não há seleção automática de fontes, ampliação de concessão nem cópia persistida de textos. Cada novo pedido relê os arquivos. A trava da missão não controla gravações externas, portanto a resposta não garante uma versão simultânea de todas as fontes.

## Consequências

O lote registra um evento de operação e contabiliza cada arquivo entregue em `contextCalls`. A concorrência fica limitada a seis arquivos de até 256 KiB por pedido. A resposta conjunta inclui caminho e texto e pode consumir mais tokens que trechos individuais. O [ensaio de latência](../../../evals/results/leitura-conjunta.md) mede uma operação delimitada. Medir em separado o efeito na escolha dos roteiros e no preço de uma sessão. Reavaliar os limites antes de atender documentos maiores ou mudar o padrão da investigação.
