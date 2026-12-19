# Investigação em laboratório aberto

[EXP-0013](../experiments/EXP-0013.md) e [matriz](../../docs/engenharia/fase-3.md). As quatro missões nativas consumiram 6.048.702 tokens. As quatro decisões e as 16 retomadas foram corretas. Reservas intactas. As demais missões usaram tarefas restritas. O perfil instalado por si só não comprova uso integral da skill.

| Bloco | Braço | Acertos | Tokens | USD estimados |
| --- | --- | --- | --- | --- |
| choose | B | 4/6 | 184.079 | 0,2923 |
| choose | P | 2/6 | 187.624 | 0,3096 |
| reading | B | 12/12 | 92.685 | 0,2472 |
| reading | P | 12/12 | 93.940 | 0,2550 |
| chamado | B | 2/3 | 89.468 | 0,1116 |
| chamado | P | 2/3 | 102.131 | 0,1257 |
| livre | B | 2/8 | 278.022 | 0,3357 |
| livre | P | 2/8 | 318.703 | 0,3489 |
| regressao | B | 2/3 | 107.937 | 0,1211 |
| regressao | P | 3/3 | 111.687 | 0,1272 |
| reproducao | B | 3/3 | 98.028 | 0,1132 |
| reproducao | P | 3/3 | 101.852 | 0,1221 |
| fixed | full | 6/6 | 88.306 | 0,1353 |
| fixed | delta | 6/6 | 88.034 | 0,1339 |
| free | full | 6/6 | 96.782 | 0,1402 |
| free | delta | 6/6 | 96.789 | 0,1405 |
| memory | none | 8/12 | 80.039 | 0,1677 |
| memory | optional | 12/12 | 149.963 | 0,2018 |
| memory | provided | 12/12 | 81.919 | 0,1806 |
| specialist | single | 7/8 | 53.762 | 0,1164 |
| specialist | self | 8/8 | 110.184 | 0,1509 |
| specialist | expert | 8/8 | 165.553 | 0,2741 |

Em choose e nas quatro modalidades de descoberta, acertos contam oportunidades positivas com efeito demonstrado. Nos outros blocos contam decisões com evidência. Tokens incluem controles e leituras de cache. Um contexto sem fonte pode justificar abstenção sem resolver a tarefa. Estimativa do cliente não informa cobrança efetiva.

B e P2 empataram em dois dos oito alvos livres. Houve dois ganhos críticos e duas perdas. Intervalo de Wilson de 95% de 7% a 59% por braço e p bilateral de sinais igual a 1. P2 aumentou tokens por alvo em 14,6%. Três controles tiveram prefixo incompatível com JSON estrito e ficaram sem crédito. Os 19 alertas nos quatro modos foram reproduzidos. Sem ganho de custo incremental ou vantagem elegível de segunda opinião.

A consulta opcional elevou os acertos de 8 para 12 em 12 contextos. O consumo por decisão subiu de 10.005 para 12.497 tokens. Quatro ganhos sem perda dão p bilateral de 0,125. Oferecer a fonte não mede recuperação espontânea. As amostras pequenas e sintéticas não demonstram transferência. Manter B.
