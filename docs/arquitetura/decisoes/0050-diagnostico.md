# 0050 · Observar entrada e efeito em momentos distintos

Estado · Aceita · 2026-12-20

## Contexto

Uma investigação pode produzir uma prova funcional correta sem acionar a skill. Uma atualização visível pode se perder na consolidação. O [histórico de eventos](0046-eventos.md) preserva a ordem e o custo. Uma série reconciliada não resolve essas duas perguntas.

## Decisão

Manter os contratos de missão e de eventos. O diagnóstico de engenharia vincula observações a eventos por identificador, versão e entidade, separa lacunas de contradições e exige leitura posterior e controle para a cadeia completa de prova. O operador não recebe esse anexo. A origem continua responsável por conferir os bytes recebidos, a autorização e as afirmações do juiz.

O laboratório temporal usa duas entidades, operação única e ciclos explícitos. Compare os mesmos passos em uma restauração saudável e na variante. Separe essas observações da pontuação de uma missão livre.

## Consequências

Uma prova incompleta suspende a inferência dependente. A decisão funcional independente continua disponível mesmo sem identificação da skill. Reavaliar antes de permitir efeitos concorrentes ou relógio de parede. Não há mudança no pacote de uso, no painel ou na CLI. Consulte o [guia](../../engenharia/diagnostico-funcional.md).
