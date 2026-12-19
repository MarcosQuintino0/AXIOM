# 0039 · Não promover a prévia automática de objetivos

Estado · Rejeitada · 2026-12-19

## Contexto

O roteamento local pode deixar intenções sem encaminhamento em pedidos compostos. A proposta usava o cliente instalado para produzir objetivos tipados com trechos literais, validava o vínculo de produto e versão na CLI e registrava bloqueios. O protótipo isolado incluía recibos para reconciliar interrupções.

## Decisão

Manter a entrada instalada e as consultas explícitas. Rejeitar a ativação da estratégia medida no [EXP-0009](../../../evals/experiments/EXP-0009.md). A candidata acertou dois dos 24 pedidos inéditos no fluxo completo e a referência acertou vinte. A meta era 23 e nenhuma indicação indevida nos dois grupos. A referência também não cumpre a meta de produto.

## Alternativas e consequências

Uma seleção explícita de objetivos, com versão fornecida pela missão em vez de inferida no texto, pode ser comparada em outro estudo. Não está ativada. Os recibos isolados não justificam publicar o interpretador nem executar sem autorização. A estratégia rejeitada consumiu mais tokens de interpretação. Não houve alteração do coordenador. Para uma nova tentativa, registre outra hipótese e reserve outra família antes de desenvolver.
