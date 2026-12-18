# 0024 · Resumo de engenharia sem conteúdo das notas

Estado · Proposta · 2026-12-18

## Contexto

A consulta local salvava todas as observações no diretório de artefatos, inclusive as que não respondiam à pergunta. Esse diretório também pode ser recolhido por ferramentas de integração.

## Decisão

Separar as sugestões locais do resumo gravado. Enviar ao gravador apenas versão do formato, situação e contagem das observações disponíveis. Oferecer uma operação que devolve a mesma projeção. Se a leitura falhar, tentar substituir o resumo por uma indicação de indisponibilidade e encerrar com erro sem repetir o material de origem.

## Consequências

O resumo permite inferir o volume de observações. Ele não comprova que o material original foi classificado corretamente. Uma falha física de gravação pode preservar arquivo antigo. Não consumir a saída de uma execução com erro. O texto ainda é necessário no retorno local de uma consulta detalhada.
