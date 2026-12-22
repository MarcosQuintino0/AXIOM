# 0056 · Leitura de contexto e diferenças entre passos

Estado · Aceita · 2026-12-22

## Contexto

Uma janela de texto pode acabar antes de uma exceção. A leitura integral de duas listas extensas também transfere dados repetidos quando a pergunta é quais valores mudaram. O [critério de valor](0054-valor-investigacao.md) preserva primeiro a qualidade.

## Decisão

Em consultas por relevância, aplicar o orçamento original antes de acrescentar `clipped.resumeLine` a um trecho. A linha absoluta começa em 1 e indica uma continuação, sem prometer completude. Preservar caminhos, alertas e permissões de leitura.

Reservar `delta` e `delta:` em `evidence` para consulta explícita. A CLI verifica o registro da execução antes de solicitar ao núcleo a comparação dos dois `value`. Uma seleção inválida ou ambígua falha. O retorno contém `id`, `from`, `to` e `changes`. Os caminhos distinguem nomes e índices. O lado ausente indica inexistência. Preservar valores integrais quando uma diferença exigir substituição do objeto para representar a ordem das chaves ou houver excesso de caminhos ou profundidade.

## Consequências

Sem novos artefatos persistidos, novo acesso a arquivos ou mudanças em `run`, `compare` e leitura comum. O cliente decide se os passos são comparáveis. Dados iguais podem estar incorretos. Arrays são posicionais, alterações extensas podem custar mais. Rever se a [medição](../../../evals/results/contexto-verificavel.md) indicar perda ao interpretar mudanças, em especial reordenações e comparações sem contexto suficiente.
