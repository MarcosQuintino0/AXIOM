# Cinco prioridades da investigação

[EXP-0066](../experiments/EXP-0066.md) · [Referência](../baselines/cinco-prioridades.md) · 22/12/2026

**Decisão.** Conservar a leitura conjunta como opção no cliente MCP. Manter a orientação de investigação instalada. A candidata chegou a uma combinação difícil adicional, mas não conseguiu explicar a divergência nesse atendimento. A redução de chamadas não produziu economia total. A estratégia simples permaneceu competitiva nos dois produtos sintéticos.

## Placar das cinco metas

| Meta de redução | Antes | Depois | Conclusão |
| --- | ---: | ---: | --- |
| Sequências difíceis, 30% menos perdas | 2/12 | 2/12 | Pendente no campo. Uma perda após nova leitura em separado |
| Histórico, 30% menos bytes | 23.278 | 9.185 | 60,54% menos, com todos os vínculos. Sem economia comprovada na investigação |
| Entrega, 50% menos aceites indevidos em falhas injetadas | 12/12 | 0/12 | Meta técnica atingida. A regra deixou passar três avisos no campo |
| Localização e leitura, 40% menos chamadas | 146 | 49 | 66,44% menos com os 120 arquivos |
| Ferramentas, 30% menos espera mediana com processo aberto | 25,90 ms | 10,38 ms | 59,91% menos com conteúdo equivalente e p95 menor |

## Qualidade por pedido

O grupo difícil é um subconjunto dos obrigatórios. As colunas de efeitos relacionados contam oportunidades em duas séries. O controle sem erro precisa de parecer sustentado. Os três avisos sem parecer ficam no denominador dos pedidos e no custo.

| Estratégia | Obrigatórios | Difíceis | Adicionais ligados | Sem defeito | Completos | Alarmes falsos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 19/20 | 11/12 | 10/14 | 4/4 | 23/24 | 0 |
| Profissional | 19/20 | 11/12 | 11/14 | 4/4 | 23/24 | 0 |
| QA anterior | 17/20 | 10/12 | 11/14 | 4/4 | 21/24 | 0 |
| QA candidato | 17/20 | 10/12 | 11/14 | 3/4 | 20/24 | 0 |

| Estratégia | Obrigatórias | Relacionadas | Úteis | Nas duas séries | US$ por útil |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 10 | 7 | 17 | 12 | 0,1099 |
| Profissional | 10 | 6 | 16 | 14 | 0,1396 |
| QA anterior | 10 | 7 | 17 | 11 | 0,1250 |
| QA candidato | 10 | 7 | 17 | 11 | 0,1582 |

Cada perfil comprovou duas das três causas incidentais em ambas as séries, somando quatro das seis oportunidades. Não há bônus pela descoberta nem penalidade pelas omissões. Não houve alarme falso ou outra alegação encaminhada sem prova segundo a rubrica. A precisão entre diagnósticos específicos avaliáveis foi de 100%. Isso não inclui avisos genéricos, nem assegura que cada frase estivesse correta. Houve, por exemplo, uma alegação de que a frequência estava correta apesar de uma divergência no roteiro e a descrição de dois sintomas da mesma causa como se fossem dois defeitos.

A candidata e o QA anterior perderam duas das 12 oportunidades difíceis cada. Na fábrica a candidata ganhou um par e perdeu a repetição do mesmo pedido. Em cursos a versão anterior não provocou uma falha de frequência. A candidata a provocou, mas não explicou que o cálculo deveria resultar em 75% e o painel indicou 50%. As perdas por falta de exposição caíram de duas para uma. A meta exigia comprovação no parecer.

O pedido simples chegou às 17 causas úteis distintas, tantas quanto os dois perfis com kit. A candidata acrescentou a contagem incorreta de caixas de expedição diante do profissional. Esse ganho não se repetiu contra o pedido simples. A estabilidade se refere às causas provadas nas duas séries.

## Custo, tempo e chamadas

| Estratégia | Tokens totais | Saída | Tempo somado | US$ de lista |
| --- | ---: | ---: | ---: | ---: |
| Pedido simples | 1.412.958 | 101.460 | 778,33 s | 1,8688 |
| Profissional | 1.571.634 | 122.932 | 909,82 s | 2,2340 |
| QA anterior | 1.824.850 | 113.617 | 911,91 s | 2,1248 |
| QA candidato | 2.001.085 | 151.543 | 1.137,86 s | 2,6895 |

| Referência | Preço | Tempo | Tokens | Causas ganhas | Causas perdidas |
| --- | ---: | ---: | ---: | ---: | ---: |
| QA anterior | +26,58% | +24,78% | +9,66% | 0 | 0 |
| Profissional | +20,39% | +25,06% | +27,33% | 1 | 0 |
| Pedido simples | +43,92% | +46,19% | +41,62% | 0 | 0 |

| Estratégia | Localizar e ler | Arquivos recebidos | Sessões com lote | Chamadas ao simulador |
| --- | ---: | ---: | ---: | ---: |
| Pedido simples | 168 | 120 | 0/24 | 68 |
| Profissional | 168 | 120 | 0/24 | 96 |
| QA anterior | 146 | 120 | 0/24 | 92 |
| QA candidato | 49 | 120 | 24/24 | 120 |

A leitura conjunta apareceu nas 24 sessões da candidata. A abertura e a leitura individual do QA anterior somaram 144 chamadas e mais duas buscas. Na candidata foram 48 chamadas e uma busca. Ambas receberam todos os 120 arquivos com numeração conferida. A economia de chamadas de consulta foi de 66,44%.

O QA anterior gerou 113.617 tokens de saída. A candidata produziu 151.543, um aumento de 33,38%. Também fez 120 chamadas ao simulador contra 92. A mudança combinou ferramentas e instruções. Não é possível atribuir a diferença total a uma só intervenção. O [ensaio do MCP](leitura-conjunta.md) isolou a leitura e encontrou 59,91% de redução na mediana aquecida e 12,30% incluindo a partida.

### Fábrica

| Estratégia | Completos | Obrigatórios | Adicionais ligados | US$ de lista | Tempo somado |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 11/12 | 9/10 | 6/8 | 0,9054 | 372,47 s |
| Profissional | 11/12 | 9/10 | 5/8 | 0,9866 | 398,38 s |
| QA anterior | 10/12 | 8/10 | 6/8 | 1,0579 | 453,49 s |
| QA candidato | 10/12 | 9/10 | 7/8 | 1,2471 | 520,91 s |

### Cursos

| Estratégia | Completos | Obrigatórios | Adicionais ligados | US$ de lista | Tempo somado |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 12/12 | 10/10 | 4/6 | 0,9634 | 405,86 s |
| Profissional | 12/12 | 10/10 | 6/6 | 1,2474 | 511,44 s |
| QA anterior | 11/12 | 9/10 | 5/6 | 1,0669 | 458,42 s |
| QA candidato | 10/12 | 8/10 | 4/6 | 1,4425 | 616,95 s |

## Memória entre sessões

Em dez retomadas sintéticas, os 23.278 bytes de notas integrais caíram para 13.000 com filtro e 9.185 com a representação indexada. A queda foi de 60,54% diante das integrais e de 29,35% diante do filtro. O modo breve existente ocupou 6.776 bytes com menos campos. A expansão dos três formatos completos preservou 83 vínculos, com 79 pares distintos somados por sessão. Os testes recusaram 11 entradas, cinco trocas de contexto e um índice inválido. O gerador inicial antecipava um evento e foi corrigido antes da medição com IA.

| Histórico | Pares corretos | Respostas completas | Tokens | Tempo somado | US$ de lista |
| --- | ---: | ---: | ---: | ---: | ---: |
| Integral | 79/79 | 10/10 | 52.837 | 58,53 s | 0,1577 |
| Filtrado | 79/79 | 10/10 | 47.581 | 57,28 s | 0,1338 |
| Indexado | 79/79 | 10/10 | 46.937 | 65,00 s | 0,1381 |

Os 30 atendimentos de extração foram concluídos. Não houve reutilização de valor revogado ou preenchimento de uma chave sem autorização de uso. Incluir os pares solicitados e a explicação de leitura diminuiu a vantagem em bytes para 49,05% sobre as integrais e 21,17% sobre o filtro. Diante do filtro, o índice consumiu 1,35% menos tokens, custou 3,24% mais e levou 13,47% mais tempo. O objetivo de representação foi atingido. Preservar o filtro simples como referência. A extração não comprova que uma IA fará menos trabalho ao investigar outro chamado.

## Entrega e leitura de evidências

A primeira triagem de avisos encontrou os três encerramentos prematuros conhecidos do [ciclo anterior](relevancia-descoberta.md), mas marcou também uma introdução seguida de parecer. Depois de limitar o exame da promessa ao último parágrafo, reconheceu os três sem marcar os outros 93. Nos testes de desenvolvimento, 12 avisos foram sinalizados e 12 controles válidos aceitos. No campo novo essa versão deixou passar os três avisos reais, dois da candidata e um do QA anterior. Um deles apenas dizia que iria entregar o parecer depois de conferir as contas.

Uma regra auxiliar de recuperação foi preparada após a revisão da fábrica, antes de julgar a segunda série de cursos. Ela sinalizou as três omissões conhecidas anteriores, as duas de fábrica e a de cursos. Houve apenas um aviso novo fora dos casos de ajuste. A revisão de mérito continua necessária.

Em 28 releituras sem ferramentas, a IA recebeu os roteiros e resultados, sem o parecer anterior. Os seis alertas entre as duas campanhas tiveram uma conclusão completa na releitura, com custo adicional de US$ 0,3162. Dois deles também pertencem às 24 sessões da candidata. Contamos essas sobreposições uma só vez no gasto da campanha.

Nos 24 pedidos da candidata, a segunda leitura sozinha e a combinação revisada das provas chegaram ao mesmo placar. Os atendimentos completos passaram de 20 para 23, os obrigatórios de 17 para 19 em 20, os difíceis de 10 para 11 em 12 e os adicionais ligados de 11 para 14 em 14. Nenhum alarme falso observado. As causas úteis distintas permaneceram em 17, com 16 comprovadas nas duas séries, ante 11. A releitura reconheceu o erro de frequência já exposto e deixou de provar uma divergência de custo ausente dos roteiros. Uma contradição entre pareceres exige arbitragem.

Uma simulação retrospectiva restringiu a segunda leitura aos dois alertas da candidata. Reutilizando os mesmos recibos, chegou a 22/24 atendimentos completos com mais 20.105 tokens, US$ 0,0956 (+3,55%) e 38,80 s (+3,41%). Conservou 10/12 nas difíceis. Alertar apenas sobre a falta de uma resposta não detecta um parecer entregue com um erro de cálculo. Essa simulação não é uma rodada adicional.

A releitura integral acrescentou 282.123 tokens, US$ 1,4721 e 624,93 s. Somada à candidata, custou US$ 4,1616 e levou 1.762,79 s, aumentos de 54,74% e 54,92% sobre a primeira passagem. Priorizar a avaliação de retomadas seletivas. Reaproveitar a prova melhorou o diagnóstico nestes casos e não demonstra melhor exploração.

## Respostas mais curtas

| Estratégia | Completos | Obrigatórios | Adicionais ligados | Saída | US$ de lista | Tempo somado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| QA candidato | 12/12 | 10/10 | 7/7 | 75.771 | 1,2962 | 562,15 s |
| QA conciso | 10/12 | 8/10 | 5/7 | 38.935 | 0,7714 | 335,10 s |

A saída caiu 48,61%, o preço caiu 40,49% e o tempo caiu 40,39%. O limite experimental de 140 palavras deixou duas causas obrigatórias e duas relacionadas sem prova, reduzindo a cobertura útil de 17 para 13 causas. Rejeitar a variante. Os dois grupos são execuções novas e uma só série por estratégia.

## Escala da campanha

As 96 sessões principais custaram US$ 8,9171 de lista e 6.810.527 tokens. Dos 2.758 roteiros tentados, 2.507 foram válidos. Com 30 extrações de memória, 24 sessões de concisão e 28 releituras, foram 178 sessões Sonnet e uma consulta de método ao Opus. Ao todo, 8.870.554 tokens e US$ 13,1695 de lista dos clientes Claude, sem os consumos do Codex. A janela de execução dos clientes foi de 32,12 minutos, com até três simultâneos. Os tempos das tabelas somam durações de sessões.

A medição não abrange o trabalho humano de revisar respostas ou manter notas. Os casos e os testes são de desenvolvimento. As repetições não constituem pedidos independentes, a carga da máquina variou e o simulador compartilha transições com a referência. Esta rodada não mede o uso da skill completa em clientes reais, nem demonstra superioridade do QA Intelligence.
