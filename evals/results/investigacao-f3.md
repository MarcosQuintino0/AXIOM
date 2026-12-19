# Investigação em laboratório aberto

[EXP-0013](../experiments/EXP-0013.md) e [matriz](../../docs/engenharia/fase-3.md). As quatro missões nativas consumiram 6.048.702 tokens. As quatro decisões e as 16 retomadas foram corretas. O cliente estimou US$ 2,3711 nas quatro missões. Máximos individuais de 1.675.672 tokens, 159,97 segundos e US$ 0,6233. Reservas intactas. As demais missões usaram tarefas restritas. O perfil instalado por si só não comprova uso integral da skill.

Atlas e Cedro são duas aplicações sintéticas. Cada escolha inicial oferece três caminhos. Nas missões seguintes são seis opções por escolha, com até dois caminhos e uma confirmação. O grupo livre tem oito positivos e quatro controles por braço. B representa a referência instalada, P a sugestão leve e P2 a política adaptativa opcional.

| Bloco | Braço | Acertos | Tokens | USD estimados | Mediana em segundos |
| --- | --- | --- | --- | --- | --- |
| choose | B | 4/6 | 184.079 | 0,2923 | 10,9 |
| choose | P | 2/6 | 187.624 | 0,3096 | 12,2 |
| reading | B | 12/12 | 92.685 | 0,2472 | 8,4 |
| reading | P | 12/12 | 93.940 | 0,2550 | 8,9 |
| chamado | B | 2/3 | 89.468 | 0,1116 | 12,6 |
| chamado | P2 | 2/3 | 102.131 | 0,1257 | 13,6 |
| livre | B | 2/8 | 278.022 | 0,3357 | 13,1 |
| livre | P2 | 2/8 | 318.703 | 0,3489 | 12,9 |
| regressao | B | 2/3 | 107.937 | 0,1211 | 14,2 |
| regressao | P2 | 3/3 | 111.687 | 0,1272 | 13,9 |
| reproducao | B | 3/3 | 98.028 | 0,1132 | 14,0 |
| reproducao | P2 | 3/3 | 101.852 | 0,1221 | 14,3 |
| fixed | full | 6/6 | 88.306 | 0,1353 | 13,0 |
| fixed | delta | 6/6 | 88.034 | 0,1339 | 12,6 |
| free | full | 6/6 | 96.782 | 0,1402 | 12,2 |
| free | delta | 6/6 | 96.789 | 0,1405 | 12,6 |
| memory | none | 8/12 | 80.039 | 0,1677 | 5,2 |
| memory | optional | 12/12 | 149.963 | 0,2018 | 7,7 |
| memory | provided | 12/12 | 81.919 | 0,1806 | 5,6 |
| specialist | single | 7/8 | 53.762 | 0,1164 | 5,8 |
| specialist | self | 8/8 | 110.184 | 0,1509 | 12,0 |
| specialist | expert | 8/8 | 165.553 | 0,2741 | 17,9 |

Em choose e nas quatro modalidades de descoberta, acertos contam oportunidades positivas com efeito demonstrado. Nos outros blocos contam decisões com evidência. Tokens incluem controles e leituras de cache. Um contexto sem fonte pode justificar abstenção sem resolver a tarefa. Estimativa do cliente não informa cobrança efetiva.

B e P2 empataram em dois dos oito alvos livres. Houve dois ganhos críticos e duas perdas não críticas. Ambos omitiram outro alvo crítico. Nenhum falso positivo foi confirmado. Intervalo de Wilson de 95% de 7% a 59% por braço e p bilateral de sinais igual a 1. P2 aumentou tokens por alvo em 14,6%. Três controles tiveram prefixo incompatível com JSON estrito e ficaram sem crédito. Os 19 alertas nos quatro modos foram reproduzidos. Sem ganho de custo incremental ou vantagem elegível de segunda opinião.

A consulta opcional elevou os acertos de 8 para 12 em 12 contextos. O consumo por acerto subiu de 10.005 para 12.497 tokens. O aumento de 24,9% excedeu o limite de 10% e impediu a adoção. Quatro ganhos sem perda dão p bilateral de 0,125. Oferecer a fonte não mede recuperação espontânea. As amostras pequenas e sintéticas não demonstram transferência. Manter B.

## Controles de engenharia

No ensaio local, a guarda bloqueou os cenários determinísticos antes da chamada de IA. A sonda confirmou leitura e consulta pelo cliente. Os testes de eventos cobrem contadores, duplicação e lacunas. Na reprodução sintética, a restauração preservou os resultados. A primeira sugestão mudou de família após refutação em 19 exemplos.

Dezesseis consultas de cobertura do histórico motivaram o teste incremental. Os doze pares novos preservaram a decisão, sem redução suficiente de custo. Em uma demonstração separada, Cypress e Playwright distinguiram falha de preparo de falha da mesma asserção de persistência, que passou após a correção. Os recibos detalhados de laboratório permanecem na engenharia local. A revisão do contrato consta do PR 76 e a da documentação do PR 77.
