# 0045 · Prontidão do cliente

Estado · Aceita · 2026-12-19

## Contexto

Na [auditoria da fase 2.3](../../../evals/results/confiabilidade-20261219.md), o cliente iniciou, mas seu executor falhou antes de abrir um recibo. Repetir a mesma tentativa consumiu contexto e não avaliou a capacidade de investigação.

## Decisão

Antes de iniciar uma campanha, o executor de engenharia pode chamar [checkReadiness](../../../scripts/observatory/missions/readiness.ts) para cada configuração. A checagem local precede a sonda. O operador fornece a verificação da consulta e o registro do cliente. A mera presença do arquivo não basta. Um [checkpoint local](../../../scripts/observatory/missions/readiness-checkpoint.ts) mantém bloqueios por cliente, versão, modo e ambiente. A etapa e a categoria identificam a falha. A trava exclusiva protege a sonda inteira. Um bloqueio é persistido antes de voltar à fila.

## Consequências

O formato de missão e a CLI de uso permanecem os mesmos. Um operador ainda precisa reconciliar o recibo, observar saldo e encerrar processos que ultrapassarem limites. O tempo por si só não permite tomar uma trava. Guarde checkpoints fora do Git. Para reverter, suspenda o lote, preserve as evidências e reverta o PR por outra revisão. Não reabra ações pendentes ou conciliadas. Consulte o [roteiro](../../engenharia/prontidao.md).
