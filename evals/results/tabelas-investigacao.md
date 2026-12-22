# Tabelas, descoberta e dez entregas

22/12/2026 · [Referência e limites](../baselines/tabelas-investigacao.md) · Piloto de desenvolvimento fora da reserva

## EXP-0052 · Tamanho e fidelidade

O ensaio de representação reconstruiu o JSON serializado em 147 de 147 casos, sem mutação. Nas 146 entradas do tipo de execução, 1.179.089 bytes caíram para 536.952. Um caso artificial adicional, com a própria marca de formato na raiz, expandiu de 101 para 334 bytes para preservar a interpretação. Onze controles curtos ficaram iguais. Nas 45 listas homogêneas de 5 a 500 registros, a comparação integral caiu de 843.641 para 300.056 bytes, redução de 64,43%. Em 18 delas a saída compacta existente omitia detalhes que precisariam de recuperação. Mediana e P95 locais de empacotar e serializar foram 0,093 e 1,422 ms ante 0,007 e 0,113 ms para serializar o original.

Em 80 chamadas de comprimento, o controle nulo ocupou 3.811 tokens de entrada por chamada. A entrada de uma mesma carga se repetiu sem diferença entre as duas passagens. A tabela soma o excedente de entrada sobre o controle por tamanho, em duas famílias e duas passagens. Não inclui o custo fixo nem a resposta.

| Itens | Integral | Script profissional | Tabela experimental |
|---|---:|---:|---:|
| 4 | 1.328 | 776 | 1.328 |
| 10 | 3.048 | 1.392 | 1.760 |
| 24 | 7.060 | 2.828 | 3.196 |
| 60 | 17.380 | 6.524 | 6.892 |
| 120 | 34.580 | 12.684 | 13.052 |
| Total elegível a partir de 10 | 62.068 | 23.428 | 24.900 |

A economia medida de 59,88% sobre a carga integral é específica desse recorte. As tuplas do script foram menores. O teste não exigia interpretar regras.

## EXP-0053 · Investigação livre

Foram 216 sessões com entrega, 1.168 roteiros reexecutados e 154 relatos. Conferir os passos em processo separado contra a referência e o alvo reproduziu as observações. Três revisores, um por conjunto de oito missões, receberam relatos em ordem aleatória sem identificação da estratégia. Foram aceitos 54, 53 e 47 relatos por domínio. Um texto trazia uma inconsistência secundária de aritmética que não mudava o limite nem a divergência comprovada. A verificação abrangeu o passo apresentado e a regra, sem validar cada comentário adicional sobre outros testes.

| Total por 72 sessões | A · Script | B · Atual | C · Tabelas |
|---|---:|---:|---:|
| Causas distintas em três blocos | 18/18 | 18/18 | 18/18 |
| Confirmadas em todos os blocos | 16/18 | 16/18 | 16/18 |
| Oportunidades confirmadas | 52/54 | 51/54 | 51/54 |
| Acertos por bloco | 17, 18, 17 | 18, 16, 17 | 16, 18, 17 |
| Críticas confirmadas | 17/18 | 17/18 | 17/18 |
| Falsos positivos e entregas inconclusivas | 0 | 0 | 0 |
| Roteiros válidos | 388 | 386 | 394 |
| Chamadas recusadas | 17 | 23 | 16 |
| Leituras adicionais de detalhe | 0 | 0 | 1 |
| Bytes dos retornos de ferramentas | 372.142 | 517.504 | 473.438 |
| Entrada nova | 666 | 672 | 670 |
| Escrita em cache | 764.759 | 837.643 | 808.491 |
| Leitura de cache | 2.481.937 | 2.668.581 | 2.585.318 |
| Saída, incluindo raciocínio | 195.254 | 203.437 | 199.092 |
| Tokens totais | 3.442.616 | 3.710.333 | 3.593.571 |
| Custo estimado em US$ | 5,2611 | 5,6531 | 5,4848 |
| US$ por causa distinta | 0,2923 | 0,3141 | 0,3047 |
| Tempo somado em segundos | 1.760,98 | 1.822,49 | 1.807,99 |
| Mediana em segundos | 26,59 | 26,24 | 26,27 |
| P95 em segundos | 33,35 | 35,60 | 35,43 |

As 56 chamadas recusadas em 55 sessões excederiam o limite de seis roteiros. A barreira impediu a execução e manteve os custos. Nenhuma sessão ficou inválida. O adaptador C aplicou tabelas em 79 respostas de 69 sessões. O tempo inclui preparação por missão e reexecução, com sessões simultâneas somadas. Exclui autoria e revisão. Os custos estimados foram reconciliados com os recibos de uso, sem somar raciocínio duas vezes.

As tabelas perderam duas oportunidades que a apresentação atual confirmou e recuperaram outras duas. Frente ao script, perderam três e recuperaram duas. As oito falhas de detecção entre os três grupos ocorreram em sessões sem divergência observada nos roteiros executados. Isso direciona a investigação futura para a escolha dos testes. O piloto não isola causalidade entre o formato e as escolhas do modelo.

## EXP-0054 · Dez entregas

Em dois produtos com dez entregas, duas repetições e três verificações por sessão, cada condição acertou as 120 decisões, incluindo 32 ocorrências de desvio e 12 críticas. Sem alertas falsos, inconclusivos, perda de regra ou erro de leitura. Cada produto foi acompanhado isoladamente. A indicação sobre mudanças foi produzida nos três grupos. O custo de manter um acervo de conhecimento real permanece sem medição.

| Soma de quatro sequências por condição | A · Script | B · Atual | C · Tabelas |
|---|---:|---:|---:|
| Entrada com cache | 236.456 | 284.796 | 240.496 |
| Tokens totais | 247.816 | 296.008 | 251.950 |
| US$ estimados | 0,9580 | 1,1499 | 0,9751 |
| US$ de entrada nas entregas 2 a 10 | 0,7610 | 0,9350 | 0,7755 |
| Segundos somados | 228,85 | 229,17 | 226,75 |
| P95 em segundos | 6,43 | 6,40 | 6,14 |

A economia de tokens totais nas dez entregas foi de 14,88% frente à apresentação atual. As tabelas consumiram mais tokens que o script profissional.

## Decisão sobre as tabelas

Valores negativos representam redução em C. As duas colunas usam os mesmos critérios. Considerar as metas gerais separadamente do caso delimitado de comparar duas observações no EXP-0055.

| Indicador | Meta | Frente a A | Frente a B |
|---|---:|---:|---:|
| Entrada total em exploração | −25% | +4,53% | −3,21% |
| Tokens totais em exploração | −15% | +4,38% | −3,15% |
| Saída de ferramentas em tokens | −30% | Sem medição isolada | Sem medição isolada |
| Custo por missão | −15% | +4,25% | −2,98% |
| Custo por causa distinta | −20% | +4,25% | −2,98% |
| Tempo somado | −10% | +2,67% | −0,80% |
| Tokens nas dez versões | −20% | +1,67% | −14,88% |
| Custo nas dez versões | −20% | +1,78% | −15,20% |
| Custo de entrada recorrente | −20% | +1,91% | −17,06% |
| Tempo até a primeira confirmação | −10% | Incompleto | Incompleto |

Nenhuma das oito metas mensuráveis foi atingida. A redução de bytes em ferramentas foi de 8,52% frente a B, com aumento de 27,22% frente a A. O excedente de entrada no controle de transporte não isola os tokens da ferramenta no campo. O tempo até a primeira confirmação permanece indeterminado pela falta de acertos em todas as oportunidades. O P95 de exploração caiu 0,47% frente à referência B e subiu 6,25% frente a A.

Manter a apresentação padrão. O veto por oportunidades perdidas vale mesmo que o agregado empate. Sem conclusão sobre uso real, QA humano, memória persistente ou superioridade geral. Em outra rodada, investigar as sequências não exercitadas com atividades inéditas e sem transmitir as soluções.

## Contabilidade da pesquisa

A série de experimentos, incluindo o estudo delimitado do EXP-0055, registrou 15.227.379 tokens Claude em 475 recibos externos, com custo de lista estimado em US$ 27,1702. Foram três orquestrações de autoria e desenvolvimento com subagentes incluídos (US$ 4,9986), duas preparações (US$ 0,0489), 80 controles de transporte (US$ 1,4773), 216 investigações (US$ 16,3990), 120 revisões de entrega (US$ 3,0830) e 54 comparações específicas (US$ 1,1634). A telemetria de Codex e revisão, o trabalho humano e a infraestrutura não foram precificados. O custo global e a cobrança da assinatura são desconhecidos.
