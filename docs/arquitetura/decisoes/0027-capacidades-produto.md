# 0027 · Capacidades declaradas na entrada por produto

Estado · Proposta · 2026-12-18

## Contexto

A [entrada por produto](../../produto.md) devolvia só a sequência de manuais. O operador não via se o plano era de análise ou de execução nem quais fontes, operações e custo cada etapa envolvia. “Analise o chamado” pedia esclarecimento, embora seja um pedido de análise claro.

## Decisão

Cada skill roteável declara um contrato fixo no código: entrada, saída, área, fontes, operações, custo relativo e dependências. A resposta `prepared` inclui `plan`, com `mode` (`analysis` ou `execution`), as etapas declaradas e `grantsAccess: false`. O modo `execution` exige pedido explícito de execução e uma etapa executável. No modo `analysis`, `run-lab-tests` sai das operações. Verbos de análise sobre chamado, ticket, história ou requisito levam a `qa-planejar`. A rota, o perfil e o recibo da [ADR 0025](0025-perfil-produto.md) não mudam. `independent-review` continua sem `plan`.

### Retomada somente leitura (02.3)

A rota ganha o campo aditivo `resume`. “Retome”, “prossiga”, “reabra” ou “continue a missão” levam a `qa-investigar` e, em `product`, à resposta `resume`: o módulo `product/session` lê `.qa/state.json` da pasta da missão sem trava nem gravação e reutiliza `remaining` do orçamento da própria sessão. Os estados `prepared`, `running`, `interrupted`, `closed` e `recorded` derivam do disco; `recorded` significa encerrada com recibo confirmado. Pendências explícitas cobrem orçamento esgotado, missão alterada, relatório ou recibo ausente e acervo indisponível, sem repetir `close`. Sem evidência, `clarify` com `no-session`. Um perfil ambíguo responde `clarify` com `product` apenas nesta entrada; `resolveProduct` lança `AmbiguousProduct` e continua fechado nos demais usos.

## Consequências

Mudança compatível e aditiva (MINOR). O plano é informativo: a declaração não concede acesso, e a missão continua sendo o limite. “Olhe esse chamado” continua vago. A retomada não continua a execução por conta própria: a skill segue na mesma sessão pelos comandos já existentes. A trava presente é tratada como `running`; uma trava órfã só é recuperada pelo próximo comando de sessão. Fica pendente o inventário do kit exportado sem acervo (02.2), validado pela integração. Os testes `product-capabilities`, `product-route`, `product-session` e `product-command` cobrem os pedidos piloto, a dupla retomada, o esgotamento, o acervo indisponível, a ambiguidade e o isolamento entre dois produtos.
