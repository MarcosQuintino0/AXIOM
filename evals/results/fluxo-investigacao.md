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

## Persistência e reabertura

No [EXP-0049](../experiments/EXP-0049.md), dois simuladores de transições de estado com salvamento e reabertura em memória. Os mesmos limites da série anterior. Três roteiros fornecidos por entrega, repetidos em processos independentes após lacrar as decisões. Não houve navegação em aplicação real. Os três métodos receberam manuais e arquivos de apoio, com versões que alteram regras secundárias. O controle independente podia usar notas, atalhos e scripts. A candidata armazenou como proposta as fontes selecionadas e tentou ajustar uma máquina de estados às previsões iniciais. Quando a máquina não reproduzia as três previsões, só aceitava uma correspondência exata de casos ou nova interpretação.

| Método | Causas | Ocorrências | Críticas | Falsos alertas | Chamadas | Tokens | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Notas por roteiro e manual principal | 9/12 | 38/44 | 18/18 | 10 | 12 | 63.796 | 82,12 | 0,08625 |
| Caderno profissional com dependências | 12/12 | 44/44 | 18/18 | 0 | 18 | 117.446 | 255,13 | 0,34190 |
| Registro e fontes da transição | 12/12 | 44/44 | 18/18 | 0 | 20 | 119.047 | 186,73 | 0,24716 |

O manual principal sozinho deixou passar seis ocorrências. As notas simples repetiram oito valores antigos nas 24 mudanças de expectativa. As outras duas estratégias acertaram as 120 previsões por método. O tempo agregado da candidata foi menor em ambos os blocos, com redução total de 26,8%. A estimativa de custo caiu 27,7%, mas os tokens cresceram 1,4%. Na segunda entrega, 11.736 tokens e 19,41 s contra zero tokens e 0,91 s do controle. Na quinta, 70.843 tokens e 110,18 s contra 65.394 e 144,00 s. O controle competente já conseguia substituir um resultado literal em uma regra sem chamar a IA. A meta de economia na segunda entrega é inalcançável em tokens quando o controle já consome zero.

Junto ao EXP-0048, o placar desta família ficou em 7/10. Além dos seis critérios de qualidade, foi atingida a redução de tempo técnico em dez entregas. Não houve compensação em todas as dimensões até a quinta.

## Referências por roteiro

O [EXP-0050](../experiments/EXP-0050.md) foi uma iteração de desenvolvimento sobre os dois simuladores já vistos. A estratégia pede as fontes por roteiro e a indicação de um estado literal que pode ser substituído sem depender de nova interpretação. A memória continua sendo uma proposta. Os dois controles foram mantidos e medidos novamente, sem chamadas compartilhadas entre grupos.

| Método | Causas | Ocorrências | Críticas | Falsos alertas | Chamadas | Tokens | Segundos | US$ estimado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Notas por roteiro e manual principal | 9/12 | 38/44 | 18/18 | 10 | 12 | 63.752 | 81,46 | 0,04238 |
| Caderno profissional com dependências | 12/12 | 44/44 | 18/18 | 0 | 18 | 116.297 | 242,60 | 0,26404 |
| Registro e referências por roteiro | 12/12 | 44/44 | 18/18 | 0 | 18 | 116.238 | 251,23 | 0,33990 |

No segundo atendimento, registro e caderno completo consumiram zero tokens, em 1,00 s e 0,90 s respectivamente. Até a quinta entrega, 62.806 tokens, 128,74 s e US$ 0,17317 no registro contra 64.518 tokens, 135,09 s e US$ 0,14844 no caderno. No total, a diferença de 59 tokens não compensa 3,6% a mais de tempo e 28,7% a mais de custo estimado. O controle anterior havia usado 117.446 tokens, 255,13 s e US$ 0,34190. A variação entre blocos e o cache não permitem converter a estimativa em garantia de preço.

Com a descoberta do EXP-0048, esta iteração atingiu os mesmos seis critérios de qualidade, sem os quatro econômicos. O ganho de tempo do EXP-0049 não se manteve na alternativa. Rejeitar o refinamento como padrão. O melhor resultado foi 7/10 em um recorte, sem atingir 8/10. Não promover a política de memória. Não usar os mesmos simuladores como prova de generalização. Para decidir sobre adoção, falta uma série autorizada independente com documentação, versões e custo de manutenção dos scripts.

## Rastreabilidade e custo

A conferência das decisões e dos insumos congelados abrangeu 72 investigações livres e 480 sessões de revisão de versões. Os dois estudos de persistência reutilizaram as mesmas entradas. Os identificadores a seguir são prefixos dos resumos SHA-256 do manifesto de decisões no laboratório privado.

| Estudo | Decisões |
| --- | --- |
| 45 | `a129c7efc0a9da91` |
| 46 | `d1603aaf688a9bc9` |
| 47 | `67c76a7590f78b02` |
| 48 | `8c7c0d945b29846c` |
| 49 | `bcfaf43b12e66a27` |
| 50 | `be01f3edf0835dbb` |

As três orquestrações e as 296 chamadas supervisionadas com registro final de Claude somaram 6.085.019 tokens com cache e US$ 9,43244 estimados. A contagem inclui duas preparações do supervisor. Não inclui Codex, recursos de CI, custos sem recibo na partida interrompida ou autoria e revisão humanas. A medição de consultas precedeu um ajuste no reconhecimento de infinitivos da rota de produto, fora do caminho de consulta. Não há dados privados, roteiros reservados ou gabaritos neste relatório.
