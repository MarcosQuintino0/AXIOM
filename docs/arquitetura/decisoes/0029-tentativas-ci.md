# 0029 · Tentativas importadas de CI

Estado · Proposta · 2026-12-18

## Contexto

Falhas de automação chegam como exportações de CI. Elas trazem retries, cópias repetidas e jobs sem observações. O Forensics só aceita um manifesto próprio. Ele não deve receber logs, segredos nem dados buscados na rede.

## Decisão

O adaptador puro `normalizeCi` converte uma exportação sintética local, declarada como sanitizada, em `ForensicsInput`. Ele usa um esquema fechado. A origem fica em `attempt.run` (`system/pipeline/run`), e o retry fica na identidade da tentativa. A identidade esperada é declarada uma vez, e as cópias seguem para a reconciliação existente, que as separa como `duplicate` ou `conflict`. Um job sem passos vira lacuna: a tentativa continua esperada e não recebe trace. O manifesto resultante passa pela mesma validação do Forensics. Um conector remoto fica para uma decisão futura.

## Consequências

Mudança compatível (MINOR). O Forensics não foi alterado. A primeira falha continua visível, as repetições não aumentam as contagens e os dados ausentes resultam em diagnóstico inconclusivo. O formato é próprio. Exportações reais exigem um mapeamento prévio para ele. Os limites de 1000 jobs e 1000 passos por job devem ser reavaliados se houver pipelines maiores. A documentação está em [tentativas de CI](../../tentativas-ci.md).

Se uma cópia não tiver observações mas outra tiver prova, a prova fica no manifesto ao lado de um marcador de lacuna (interrupted, ci-missing-observations). O Forensics reconhece o conflito. O marcador representa importação incompleta, sem afirmar que a execução foi interrompida. As demais tentativas são avaliadas normalmente.
