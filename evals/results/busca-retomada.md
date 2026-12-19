# Resultado · recuperação local

[EXP-0015](../experiments/EXP-0015.md) encerrou a seleção no desenvolvimento. Nenhuma estratégia atingiu 22/24 entre três antes mesmo do corte de confiança no acervo inicial. As 36 consultas novas permaneceram fechadas.

| Método | Documentos | Primeiro / entre três antes do corte | Úteis / enviados | Abstenções corretas |
| --- | --- | --- | --- | --- |
| L | 4 a 6 | 16 / 17 | 14 / 15 | 12/12 |
| L | 100 | 14 / 15 | 14 / 22 | 7/12 |
| L | 1000 | 14 / 15 | 14 / 22 | 7/12 |
| S | 4 a 6 | 17 / 20 | 13 / 13 | 12/12 |
| S | 100 | 11 / 13 | 6 / 6 | 12/12 |
| S | 1000 | 8 / 9 | 4 / 4 | 12/12 |
| H | 4 a 6 | 18 / 20 | 18 / 36 | 0/12 |
| H | 100 | 12 / 12 | 12 / 36 | 0/12 |
| H | 1000 | 11 / 11 | 11 / 36 | 0/12 |

L usa BM25 com normalização de termos. S usa Xenova/multilingual-e5-small na revisão 761b726dd34fb83930e26aab4e9ac3899aa1fa78, ONNX quantizado em CPU, média mascarada e normalização L2. Na base, L recuperou três fontes em primeiro lugar que S perdeu e S recuperou quatro que L perdeu. Isso justificou avaliar H, fusão por posição recíproca com constante 60. Para H não encontramos corte elegível na grade. Os números de H mostram o diagnóstico sem corte.

Enviamos no máximo uma referência por consulta ao receptor de teste, sem IA. Cada acerto entregue vale também como acerto entre três. A precisão inclui envios indevidos nos negativos. Os 324 registros não são independentes. Os distratores são sintéticos. Avaliar mais de um trecho sem perder precisão exige novo desenho. Manter a referência operacional. O ganho na descoberta de defeitos permanece desconhecido.

A grade cruza os escores e as margens sobre o segundo colocado observados na base, incluindo zero. Exigimos acerto das 12 abstenções e precisão mínima de 90%, maximizando acertos em primeiro e depois minimizando envios. A auditoria das 2.367 posições disponíveis até o décimo lugar e dos envios não encontrou exposição indevida.

Na calibração isolada de B, a primeira sessão nativa descobriu a skill de investigação sem ativá-la. A segunda acionou a entrada geral, fora da lista prevista pelo coletor. Interrompemos após três sessões, com 109.157 tokens, cerca de 52 segundos e USD 0,145 estimados, além de 25.307 tokens em duas sondas. O juiz considerou as três respostas corretas, com duas reproduções do mesmo defeito e um controle. Nenhum par comprovou a ativação exigida. Revisar a restrição de seleção antes de outra série. Não há estimativa de benefício operacional.
