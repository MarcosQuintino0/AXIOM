# 0025 · Perfil local por produto

Estado · Proposta · 2026-12-18

## Contexto

Uma mesma equipe usa várias pastas de missão. O pedido de impacto e o planejamento precisam partir da mesma entrega sem misturar dados de produtos ou transformar texto de terceiros em autorização.

## Decisão

O operador associa a pasta a uma entrega e a um escopo privado no [perfil local](../../produto.md). A CLI resolve uma única associação, valida a missão, consulta referências e devolve os manuais em ordem. O agente aplica os limites da missão. As referências Git já devem existir localmente. O encerramento confirmado permite um recibo opcional fora da sessão, sem texto do cliente.

## Consequências

A entrada é compatível e opcional (MINOR). O agente precisa carregar as instruções. A gravação após o fechamento pode falhar separadamente e não invalida o relatório. O histórico fornece contagens e identificadores. A incorporação de regras continua sujeita à revisão. Reavaliar a seleção por expressões se os pedidos reais mostrarem ambiguidades recorrentes. Os testes de integração de produto cobrem a separação por entrega, o fluxo entre missões e as restrições de escrita.
