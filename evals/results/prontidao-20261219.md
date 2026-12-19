# EXP-0012 · Resultado de prontidão

A recontagem das oito sessões anteriores confirmou 417.554 tokens, 319.978 nas duas falhas nativas de leitura. Na sonda nova, o processo do Codex terminou com zero, mas o executor interno retornou menos um antes da leitura. A fila cancelou duas tentativas equivalentes. O mesmo shell executou a consulta fora do cliente. A razão interna do bloqueio permanece desconhecida.

Claude leu o recibo e consultou a versão. A sonda consumiu 53.191 tokens. A do Codex consumiu 52.513. Não foi possível separar o contexto inicial. Não estimamos economia entre protocolos.

A primeira missão ultrapassou o teto de 1.300.000 tokens na segunda retomada. O executor interrompeu o lote com 1.324.631 tokens, dos quais 1.232.428 eram leitura de cache. Um adendo isolou as duas consultas restantes e as três sessões seguintes. Não agregamos essas séries como qualificação de quatro missões homogêneas. O [guia](../../docs/engenharia/prontidao.md) descreve os limites. A decisão é manter B sem promoção.
