# 0014 · Validade do resumo de limpeza

Estado · Proposta · 2026-12-17

## Contexto

O supervisor precisa dos identificadores da sessão, da área e dos recursos para recuperar operações interrompidas. Esses campos e as referências da observação podem conter informações privadas. Um leitor de relatório precisa saber se a limpeza tem prova recente.

## Decisão

O supervisor consulta o diário local e escolhe o prazo de divulgação conforme a política do produto. O resumo usa o instante do último evento de limpeza confirmado por observação independente. Compara esse evento ao recibo vigente e aplica a mesma validação de restauração usada na conciliação. O prazo da reserva rege a recuperação do trabalho e pode terminar antes da validade da prova.

Uma prova válida revela o estado e o número de recursos desfeitos. Ao vencer o prazo, a consulta devolve apenas a versão do formato e o estado de indisponibilidade. A consulta também omite o motivo de uma falha de leitura.

## Consequências

O supervisor continua responsável pela autorização e pelo relógio. O resumo representa o instante de consulta. Quem o exibe deve recalculá-lo ao abrir o relatório. A função não revoga cópias já exportadas. A política de retenção do diário continua independente da divulgação.

O contrato de conciliação, o formato persistido e os arquivos distribuídos nas suítes permanecem iguais. O resumo serve para comunicação e não permite aprovar uma entrega. Conferir os limites nos [testes do resumo](../../../tests/unit/cleanup-summary.test.ts) e na [instalação isolada](../../../tests/contracts/consumer-install.test.ts).
