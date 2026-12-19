# 0034 · Consulta local explícita

Estado · Aceita · 2026-12-18

## Contexto

O [ADR 0033](0033-adaptadores.md) define importação local de propostas e tentativas. Uma investigação precisa conseguir ler esses dados pela CLI sem introduzir um classificador novo de intenção nem depender de uma conta externa.

## Decisão

O operador habilita dois comandos adicionais com `QA_OPERATIONAL=1`. Cada chamada de `product-data` aceita exatamente um seletor conhecido. A consulta de chamado usa a própria missão. As demais leituras exigem uma entrega compatível e fontes concedidas pelo cadastro e pelo manifesto. Os nomes e locais de entrada são fixos. Uma fonte ausente não confere cobertura nem confirma um defeito.

A escrita no acervo fica separada em `product-sync`. Ela exige acesso de gravação, fonte Sprints concedida e manifesto `inputs/operation.json` válido com a entrega do perfil e a fonte `sprints` entre as autorizadas. O texto de uma missão nunca aciona uma sincronização. A entrada natural `product` e o processo de encerramento permanecem iguais. O [guia do operador](../../consulta-local.md) descreve a preparação e a reversão.

## Consequências

Mudança compatível (MINOR). Não há execução de testes, fila, nova autorização ou seleção automática de dados pela intenção. O operador prepara os arquivos, mantém a data de referência válida e garante a correspondência entre o manifesto, o teste e a regra revisada. Os testes de entrada e histórico verificam leituras, bloqueios, validade e isolamento. Uma comparação de roteamento separada não qualifica essas consultas como fluxo autônomo.

A [ADR 0037](0037-rastreio-consulta-local.md) acrescenta rastreio opcional ao seletor único.
