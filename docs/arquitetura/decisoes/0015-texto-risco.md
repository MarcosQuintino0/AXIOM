# 0015 · Preservar a justificativa de um risco

Estado · Proposta · 2026-12-17

## Contexto

A sessão reduzia cada campo do risco a 400 unidades UTF-16. A parte final de uma justificativa pode distinguir em que condição o defeito aparece. Um título cortado também pode fazer dois riscos diferentes parecerem iguais. O [vínculo entre missões](0009-risco-planejado.md) verifica o registro persistido e, sozinho, não detecta uma perda anterior à gravação.

## Decisão

Depois de mascarar dados sensíveis e aparar espaços nas extremidades, aceitar até 4.096 unidades UTF-16 no motivo e 400 em cada um dos campos título, área e fonte. O limite maior permite explicar a condição, a consequência e o controle mantendo o tamanho do registro limitado. Para riscos declarados, recusar o lote que exceda esses limites antes de deduplicar o risco ou alterar o plano. Para sugestões automáticas, contabilizar as que excedam o limite entre as omitidas da origem correspondente. Expor a parcela por tamanho no campo opcional `omitted.oversized`, mantendo os totais compatíveis com sessões anteriores. Preservar o recorte de entrada de 12 critérios e 16 riscos de impacto antes da deduplicação. Procurar substitutos além desse recorte faria o volume de leitura depender da qualidade dos textos de origem. Um marcador de corte ainda deixaria incompleta uma condição usada na deduplicação ou no compartilhamento. Manter a primeira declaração válida para a mesma área e título.

## Consequências

O detalhe de omissões é opcional nas sessões e o cálculo do recibo permanece o mesmo. O custo de armazenar uma justificativa pode crescer até 3.696 unidades por risco, para no máximo 100 riscos na sessão. Quem enviava textos acima dos limites precisa resumir a entrada e repetir o comando. Não preencher partes perdidas em sessões existentes por inferência. Rever os limites se a medição de sessões reais apontar perda de informação ou custo excessivo.
