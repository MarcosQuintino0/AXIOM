# Resultado · recuperação local

[EXP-0015](../experiments/EXP-0015.md) encerrou a seleção no desenvolvimento. Nenhuma estratégia atingiu 22/24 entre três antes mesmo do corte de confiança no acervo inicial. As 36 consultas novas permaneceram fechadas.

| Método | Distratores | Primeiro / entre três antes do corte | Úteis / enviados | Abstenções corretas |
| --- | --- | --- | --- | --- |
| L | 0 | 16 / 17 | 14 / 15 | 12/12 |
| L | 100 | 14 / 15 | 14 / 22 | 7/12 |
| L | 1000 | 14 / 15 | 14 / 22 | 7/12 |
| S | 0 | 17 / 20 | 13 / 13 | 12/12 |
| S | 100 | 11 / 13 | 6 / 6 | 12/12 |
| S | 1000 | 8 / 9 | 4 / 4 | 12/12 |
| H | 0 | 18 / 20 | 18 / 36 | 0/12 |
| H | 100 | 12 / 12 | 12 / 36 | 0/12 |
| H | 1000 | 11 / 11 | 11 / 36 | 0/12 |

L usa termos e S usa E5 multilíngue local quantizado. Na base, L recuperou três fontes em primeiro lugar que S perdeu e S recuperou quatro que L perdeu. Isso justificou avaliar H, fusão por posição recíproca com constante 60. Para H não encontramos corte elegível na grade. Os números de H mostram o diagnóstico sem corte.

Enviamos no máximo uma referência por consulta ao receptor de teste, sem IA. Cada acerto entregue vale também como acerto entre três. A precisão inclui envios indevidos nos negativos. Os 324 registros não são independentes. Os distratores são sintéticos. Avaliar mais de um trecho sem perder precisão exige novo desenho. Manter a referência operacional. O ganho na descoberta de defeitos permanece desconhecido.
