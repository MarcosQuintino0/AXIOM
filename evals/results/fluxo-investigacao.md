# Consultas, investigação livre e memória de regras

[Referência, objetivos e critérios](../baselines/fluxo-investigacao.md) · [Área do produto](../../docs/investigation-intelligence.md)

## O que entrou no produto

O [EXP-0044](../experiments/EXP-0044.md) sustenta a carga seletiva de módulos e a consulta sequencial opcional. O [EXP-0045](../experiments/EXP-0045.md) motivou a correção de intenção. O conjunto dirigido de pedidos em português passou de 13/24 a 24/24. Os onze pedidos antes omitidos eram buscas de regressões. Os treze controles permaneceram corretos. Cinco formulações adicionais descobertas na revisão confundiam a descrição de testes executados com uma ordem. Elas e três ambiguidades adicionais com o infinitivo foram corrigidas e cobertas. Esta é uma verificação dirigida de roteamento, sem evidência de generalização a pedidos arbitrários.

## Consulta em milissegundos

Medianas de 48 sessões por alternativa na distribuição final. A coluna de três pedidos inclui a saída do processo. As unidades das outras colunas são por resposta. O conjunto tem 144 respostas por alternativa, 48 primeiras e 96 recorrentes.

| Método | Primeira | Recorrente | Mediana geral | P95 geral | Três pedidos |
| --- | ---: | ---: | ---: | ---: | ---: |
| Avulsa anterior | 248,96 | 246,44 | 247,67 | 267,32 | 768,16 |
| Avulsa nova | 107,57 | 106,32 | 106,83 | 121,88 | 344,52 |
| Sessão com arquivo | 111,54 | 8,37 | 8,84 | 115,70 | 136,70 |
| Filtro simples avulso | 59,62 | 57,69 | 58,27 | 63,03 | 195,00 |

As quatro alternativas localizaram 108/108 referências a cada rodada. Foram 2.592 ocorrências com repetições por alternativa. A comparação histórica de 265,6 ms usava outras entradas. As medições incluem cache do sistema operacional. A mediana geral de 8,84 ms inclui duas respostas recorrentes para cada primeira. Por isso, o P95 de 115,70 ms ainda reflete a abertura. A primeira resposta não atingiu sequer o mínimo de 100 ms. Não houve redução de tokens comprovada pela mudança de transporte.

Com 80 fontes, a mediana de resposta recorrente foi 30,97 ms, contra 336,81 ms na versão original. Em seis sessões de 30 pedidos no conjunto pequeno, o custo mediano por consulta incluindo abertura e encerramento foi 12,08 ms. Em outro ensaio pareado, a mediana recorrente caiu de 8,08 ms com arquivo reescrito para 6,40 ms com os termos enviados diretamente. O P95 passou de 10,16 para 7,45 ms. As 174 respostas recorrentes por modalidade apresentaram os mesmos resultados. O alvo de 4 a 5 ms continua aberto.

Na versão anterior à extração de uma função auxiliar, as medianas foram 249,51 ms na chamada avulsa original, 107,02 ms na nova e 6,15 ms na recorrência com termos diretos. Repetimos a avaliação com o código final. A primeira execução exploratória com arquivo marcou 8,35 ms na recorrência. Após restringir as mensagens públicas, uma execução foi rejeitada porque o cliente deixou de distinguir sessão ocupada. Restauramos um aviso fixo e repetimos a prova integral. Os controles finais passaram nos três modos da CLI, incluindo alteração de fonte e termos, bloqueio por outro processo, revogação, recuperação e histórico dos comandos.

O protótipo Rust com otimizações foi medido separadamente em 40 observações por célula. Ler e varrer 72 linhas levou 0,518 ms no Node e 0,438 ms no Rust. Com 12.288 linhas, 5,909 e 2,233 ms. Só abrir um processo Rust vazio custou 26,92 ms. Não há medição de uma CLI inteira reescrita em Rust. Manter a distribuição atual e não introduzir outro executável por consulta.

## Investigação livre

No primeiro piloto, três aplicações de estados em memória. Cada sessão iniciou vazia e recebeu um pedido curto, documentos e operação local por MCP. O modelo escolheu as sequências de ações. Um avaliador separado conferiu os relatos sem o nome da estratégia. O supervisor experimental local passou em 37 verificações e duas preparações reais. Não houve mudança do supervisor oficial ou reabertura da fase 3.4.

| EXP-0045 | Causas alvo | Oportunidades | Críticas | Relatos confirmados | Ações | Tokens com cache | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| IA com prompt profissional | 6/6 | 12/12 | 6/6 | 18/18 | 749 | 422.883 | 261,49 | 0,79033 |
| Mesmo prompt e recorte da skill | 6/6 | 11/12 | 6/6 | 14/15 | 565 | 417.454 | 238,42 | 0,74734 |

As duas estratégias descobriram a mesma sétima causa não planejada, inclusive em um controle. As seis menções adicionais do controle e as três da candidata representam uma única causa. A revisão posterior de um JSON inválido comprovou mais um alvo e outra ocorrência da causa adicional. Mantivemos o relato inconclusivo no placar primário. Os roteiros foram reproduzidos. Em 18 sessões assistidas houve zero usos da busca opcional. Os tempos são somas das sessões e do replay, sem autoria ou julgamento. A aplicação inteira do QA Intelligence não foi ensaiada.

## Custo de dez entregas

No [EXP-0046](../experiments/EXP-0046.md), dois setores novos com regras de cálculo e mudança de política. A avaliação percorreu dez entregas duas vezes por setor. O interpretador não recebeu o resultado observado. Foram 120 sessões em processos separados. Incluímos leitura, persistência, reabertura, comparação e repetição da comparação. O confronto usa observações simuladas e não inclui a operação de uma tela.

| Método | Causas distintas | Ocorrências | Críticas | Chamadas | Tokens | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Notas profissionais com pedido integral | 15 | 48/48 | 24/24 | 40 | 208.873 | 230,09 | 0,26742 |
| Notas com igualdade de regras e entrada | 15 | 48/48 | 24/24 | 16 | 82.806 | 97,98 | 0,09403 |
| Mesma política e registro de propostas | 15 | 48/48 | 24/24 | 16 | 82.822 | 98,23 | 0,11062 |

O rótulo administrativo do pedido mudava a cada versão e o primeiro controle sempre consultou a IA. A economia de 60,3% dos tokens frente a esse controle desapareceu com as notas de igual capacidade. Nenhum grupo emitiu alerta falso ou reutilizou resultado vencido nas 24 mudanças de expectativa. O registro sinalizou 108 pendências. Na segunda entrega, com regra alterada, as notas comparáveis usaram 20.593 tokens e 23,71 s, contra 20.594 e 22,83 s. Na quinta, 41.356 e 50,10 s contra 41.339 e 49,26 s, com custo maior no registro. A pequena diferença de tempo mudou de sinal na décima.

No [EXP-0047](../experiments/EXP-0047.md) usamos novas entradas estruturadas, incluindo mudanças de valor sem mudança de regra. O controle independente também criou seu próprio interpretador de fórmulas. Ambos os interpretadores rejeitam código executável. Uma partida sem decisões gravadas foi interrompida por tentativa de ler um caminho ausente na primeira versão do registro. A ausência foi tratada como histórico vazio antes do congelamento integral. Não houve substituição de previsões.

| Método no EXP-0047 | Causas | Ocorrências | Críticas | Chamadas | Tokens | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Notas com histórico de casos exatos | 13 | 46/46 | 32/32 | 28 | 140.327 | 158,82 | 0,16094 |
| Notas profissionais com fórmulas | 13 | 46/46 | 32/32 | 12 | 62.884 | 83,27 | 0,08834 |
| Registro e expressão proposta | 13 | 46/46 | 32/32 | 12 | 65.936 | 89,66 | 0,10316 |

Os três métodos acertaram as 120 previsões de cada grupo, incluindo as 66 expectativas alteradas. O registro usou 4,9% mais tokens e levou 7,7% mais tempo que as fórmulas independentes. As quatro observações da segunda entrega somaram 21.877 tokens e 26,54 s no registro contra 20.951 e 25,27 s no controle. Até a quinta, foram 43.773 contra 41.816 tokens, 57,25 contra 53,33 s e US$ 0,06719 contra US$ 0,05808. O preço por chamada depende do cache. O registro e a estratégia mudaram juntos. A diferença não estima o custo isolado do registro.

## Entrega de evidências e decisão

No [EXP-0048](../experiments/EXP-0048.md), três novos simuladores. Os dois grupos tiveram de vincular a conclusão ao roteiro, ao passo e ao efeito em uma chamada dentro da mesma cota. As 36 sessões entregaram recibo válido. O juiz recebeu 24 relatos e confirmou todos. O replay reproduziu todas as observações dos roteiros. Não se verificou separadamente cada menção a outro roteiro feita dentro de uma justificativa.

| Método | Causas | Oportunidades | Críticas | Relatos confirmados | Ações | Tokens | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| IA com prompt profissional | 6/6 | 12/12 | 6/6 | 12/12 | 867 | 634.798 | 290,77 | 0,85267 |
| Mesmo prompt e recorte da skill | 6/6 | 12/12 | 6/6 | 12/12 | 683 | 604.408 | 253,99 | 0,77872 |

Foram 108 roteiros no controle e 92 na candidata. Três chamadas de execução inválidas foram contabilizadas no controle. Não houve uso da opção de busca em nenhuma das 18 missões assistidas. Neste piloto a diferença foi de 4,8% dos tokens e 12,6% do tempo. Os alvos mudaram em relação ao EXP-0045. A comparação entre os pilotos não demonstra causalidade. Estes resultados não qualificam a versão completa.

| Critério | EXP-0045 e 46 | EXP-0048 e 47 |
| --- | --- | --- |
| Cobertura das causas do controle | 7/7 e 15/15 | 6/6 e 13/13 |
| Críticas | 6/6 e 24/24 | 6/6 e 32/32 |
| Precisão com prova completa na exploração | 14/15 | 12/12 |
| Replay dos roteiros apresentados | 100% | 100% |
| Perda crítica por memória vencida | 0 | 0 |
| Segunda entrega, tempo e tokens | Não atingiu | Não atingiu |
| Acumulado, tokens e custo | Não atingiu | Não atingiu |
| Acumulado, tempo | Não atingiu | Não atingiu |
| Compensação na quinta e na décima | Não atingiu | Não atingiu |
| Causas alvo nas duas repetições | 5/6 | 6/6 |
| Total contra o melhor controle correto | 4/10 | 6/10 |

A contagem conservadora inclui o inconclusivo contra a precisão e a estabilidade da primeira investigação. A cobertura considera a união dos dois blocos. A reprodução considera o que de fato foi executado. Nenhuma evidência de perda crítica ou de falso positivo adicional nos grupos assistidos. A nova medição permanece abaixo de 8/10.
