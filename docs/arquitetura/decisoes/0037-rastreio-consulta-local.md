# 0037 · Rastreio opcional da consulta local

Estado · Proposta · 2026-12-19

## Contexto

O [ADR 0034](0034-consulta-local.md) admite exatamente um seletor por chamada de `product-data`. Um cliente que reaproveita as cinco consultas precisa saber de onde veio cada resposta, se a fonte estava disponível e quanto contexto foi lido, sem mudar a saída que outros clientes já consomem.

## Decisão

O seletor aceita a opção explícita `--trace` como segundo e último argumento. Sem ela, a saída permanece idêntica. Com ela, a resposta ganha um campo separado `trace`, e os demais campos não mudam. A opção não concede autorização: a habilitação, o cadastro, o modo cego, o manifesto e as fontes concedidas são verificados antes de qualquer leitura, como antes.

O rastreio registra a área, as fontes pedidas, a entrega, o critério e a revisão do manifesto, a data `asOf` do escopo como momento, a execução `run` como tentativa, o acesso `local-file` com `corporate: false` e a disponibilidade: `available`, `missing`, `empty`, `conflict`, `error`, `blocked` ou `not-granted`. A medição usa só metadados dos arquivos abertos: tamanho em bytes antes e depois da leitura, sem reler conteúdo. O campo `unchanged` compara esses metadados. O identificador deriva do estado consultado, de modo que um reenvio produz o mesmo valor e nada é gravado. `usedBytes` fica nulo, pois só o cliente sabe quanto usou.

## Consequências

Mudança compatível (MINOR). A rota `product`, o roteamento e o acervo não mudam. Uma fonte não concedida não é sequer localizada. O caminho do acervo privado não aparece no rastreio. A prova de cobertura conta os bytes das provas citadas pelo resultado, sem compará-las antes da leitura. Os testes de rastreio cobrem a jornada completa, a repetição com fonte indisponível, a compatibilidade da saída e as opções inválidas.
