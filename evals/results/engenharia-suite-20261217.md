# EXP-0005 · A suíte completa com dois processos

Em 17/12/2026 comparamos a série (A) com dois processos (B) seguindo o [protocolo](../experiments/EXP-0005.md). Mantivemos todos os 184 arquivos. Instalação do consumidor e disputa por arquivos ficam na fila exclusiva. Os outros 182 podem compartilhar o tempo de execução, cada um em seu próprio processo. A seleção por impacto não controla a suíte.

## Como comparar

Cada par usou o mesmo checkout limpo, quatro processadores lógicos no GitHub, Node 24.11.1 e o lockfile `b0366f6b4ac6a919413915e254d6d06de5e870c553a74696292751e4ddb6b374`. Alternamos AB em pares ímpares e BA em pares pares. Cada par começou em uma máquina nova, cada braço em uma pasta temporária nova. O segundo braço pode aproveitar o cache do sistema. Não atribuímos essa diferença ao executor. Não houve inferência de modelo durante os braços. O tempo medido vai da abertura da pasta temporária à limpeza na versão corrigida. Fila, instalação, coleta de cobertura e envio de artefatos ficam fora desse tempo.

Comparamos hashes de listas ordenadas de arquivo, hierarquia, nome e ocorrência, além do resultado de cada caso. O ganho é a mediana de 100 × (1 − B/A) por par. O p95 é descritivo, aqui o maior tempo observado. Um par incompleto permanece visível e fica fora das estatísticas. As revisões abaixo são as executadas pelos jobs, que podem diferir dos commits que dispararam os workflows temporários.

## Primeira rodada

Em Windows local, um par de desenvolvimento com 1.305 IDs iguais levou 455,29 s em série e 237,56 s em paralelo. Na [primeira rodada remota](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50059173230), revisão `4e927b6cf173589d33c6efebfce42338fcf93460`, passaram 10 pares por sistema com os mesmos 1.305 IDs. O ganho mediano foi 30,71% no Linux e 36,66% no Windows. Mesmo assim, os 40 braços medidos deixaram entradas na pasta temporária, incluindo dados de teste. A contagem de 33 entradas por braço também incluía cache do navegador.

Um teste que interrompia o preparo reproduziu a sobra. Em seguida, o lançador passou a delimitar uma pasta por execução e a conferir a identidade dela antes da limpeza. O teste passou depois da correção e preservou o marcador externo. Encerramento forçado do processo ainda pode impedir a limpeza. Usamos os vinte pares restantes para qualificar essa correção, sem testar quatro processos.

## Coleta de cobertura

O relatório de um braço podia ser lido pelo seguinte. No Linux, a primeira comparação variou em uma linha coberta de `evidence-panel.ts`. A leitura de `coverage/coverage-final.json` pela ferramenta de engenharia impediu isolar a causa. Também havia 13/16 ramos alterados cobertos, abaixo do piso. No Windows, o coletor retornou 0/0 nos dois modos. Descartamos essas medições para a decisão. Acrescentamos casos negativos para falha do executor e perda de inventário. Na [coleta instrumental separada](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50062797565) em `cf0cde0e4f866c86355992ff993319dbc5196715`, passamos os argumentos diretamente ao c8 e exigimos saída não vazia em diretórios separados. Essa coleta não acrescenta pares à amostra de tempo. Os dois jobs somaram 29,73 minutos de executor, com 78 s de fila no Linux e 71 s no Windows. A segunda rodada anterior, ainda com diretórios compartilhados, havia medido 22/26 ramos alterados no Linux e 0/0 no Windows.

## Segunda rodada

Na [rodada com limpeza](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50061137693) em `97172099faab436619a6425130f2697f42159e7f`, os 39 braços cronometrados preservaram os mesmos 1.306 IDs e a árvore limpa, sem entradas residuais de teste no diretório monitorado. Desconsideramos cache do carregador tsx e compilação do Node. O SHA-256 do inventário foi `82e5ff3b85137c99e87a7e8c989872ee502c116c61324c9a8e4a1b16af0f0cb5`. Um dos 39 braços falhou.

| Par | Ordem | Linux A (s) | Linux B (s) | Ganho (%) | Windows A (s) | Windows B (s) | Ganho (%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | AB | 382,69 | 263,71 | 31,09 | 331,43 | — | — |
| 2 | BA | 264,87 | 179,34 | 32,29 | 380,68 | 239,43 | 37,11 |
| 3 | AB | 331,68 | 225,31 | 32,07 | 270,39 | 162,54 | 39,89 |
| 4 | BA | 360,27 | 254,41 | 29,38 | 312,96 | 193,21 | 38,26 |
| 5 | AB | 240,18 | 163,74 | 31,83 | 297,68 | 192,62 | 35,29 |
| 6 | BA | 312,86 | 215,42 | 31,15 | 321,72 | 207,4 | 35,54 |
| 7 | AB | 353,96 | 243,01 | 31,35 | 269,32 | 185,61 | 31,08 |
| 8 | BA | 367,13 | 258,08 | 29,71 | 312,79 | 203,97 | 34,79 |
| 9 | AB | 256,57 | 169,29 | 34,02 | 381,95 | 236,33 | 38,13 |
| 10 | BA | 377,37 | 265,95 | 29,53 | 388,16 | 251,09 | 35,31 |

No [par 1 de Windows](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50061137693/job/154331931612), o teste de navegação do [mapa](../../tests/browser/product-map.test.ts) localizou o resumo das evidências e excedeu 3.500 ms ao pressionar Enter na série. A causa não foi isolada. O braço B não chegou a iniciar. Não houve reposição, aumento do limite ou remoção do teste.

| Sistema | Completos | Mediana A → B | Ganho mediano | p95 A → B | Soma A → B em pares completos |
| --- | ---: | ---: | ---: | ---: | ---: |
| Linux | 10/10 | 342,82 → 234,16 s | 31,25% | 382,69 → 265,95 s | 3.247,59 → 2.238,26 s |
| Windows | 9/10 | 312,96 → 203,97 s | 35,54% | 388,16 → 251,09 s | 2.935,65 → 1.872,20 s |

Separando a ordem, o ganho mediano AB e BA foi 31,83% e 29,71% no Linux, 36,71% e 35,54% no Windows. As imagens foram 20261129.15.1 e 20261214.36.1 no Linux, 20261207.335.1 e 20261213.340.1 no Windows. A variação entre máquinas limita a extrapolação. A comparação de tempos usa o mesmo executor de testes auditado com uma ou duas vagas. O comando nativo do Node é outra referência.

## Custo e limites

Os 22 jobs da primeira rodada consumiram 221,95 minutos de executor, incluindo a instrumentação. As filas medianas foram 2 s em ambos os sistemas, máximas de 461 s no Linux e 4 s no Windows. Os 22 da segunda consumiram 221,70 minutos, incluindo a tentativa que falhou. As filas medianas foram 2 s no Linux e 102 s no Windows, máximas de 573 e 463 s.

A [CI em série do PR 31](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50061794184) em `d48e446` já separava os controles estáticos. Foram 1.308 testes por sistema. O maior job levou 551 s e os quatro jobs de Qualidade somaram 1.266 s, sem Skills. Na [referência anterior](../baselines/README.md#suíte-completa-em-17122026) os dois jobs de Qualidade somaram 1.456 s. Repositório, capacidade dos executores, cache e revisão mudaram entre PRs. Uma execução não demonstra ganho causal de ponta a ponta nem a meta de oito minutos na mediana.

A confirmação da falha de um teste, os controles negativos e o inventário idêntico dão evidência sobre o executor. Ainda não medimos a sensibilidade em 20 regressões distintas. Manter a suíte integral em todos os PRs.

## Critério para a CI

Com 1.309 IDs por braço, o controle isolado em Linux registrou 57.633/61.488 linhas, 18.174/19.938 ramos e 3.771/4.144 funções nos dois modos. Em engenharia as alterações atingiram 136/139 linhas e 35/37 ramos em ambos. Não houve alteração funcional de `src` para calcular cobertura diferencial. A lista de arquivos, a separação das filas, o medidor e a limpeza não mudaram entre as revisões de velocidade e cobertura.

No Windows, os dois braços também aprovaram os mesmos 1.309 casos e cobriram 57.633/61.488 linhas e 18.169/19.932 ramos. O diferencial de engenharia coincidiu com o do Linux. O par de cobertura não substitui o par cronometrado interrompido.

Os totais iguais escondem uma diferença de denominador. Em engenharia, foram 1.878/2.020 e 1.877/2.019 ramos, respectivamente. Em `src`, 16.296/17.918 e 16.297/17.919. A quantidade de ramos descobertos permaneceu igual por arquivo. Os vetores brutos coincidiram em 437 dos 439 arquivos. Em `cases.ts` e `network-controls.ts` variou a quantidade de ramos registrados. O relatório original não preservou suas posições.

A [verificação por posição](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50065978187) no mesmo SHA é a última reposição instrumental do Linux. Conferir locais de linhas e ramos sem execução em cada arquivo e preservar a comparação agregada anterior. Bloquear a adoção se houver nova lacuna ou se a evidência permanecer inconclusiva. O [PR 31](https://github.com/MarcosQuintino0/QA-inteligence/pull/31) registra essa conferência, o parecer e os tempos finais da CI. As coletas instrumentais não entram no cálculo da velocidade.

No Linux, a meta de tempo foi superada nas duas ordens e o p95 e o custo de execução caíram. A candidata usa dois processos na suíte integral dessa plataforma. No Windows, manter a execução em série até investigar a falha e qualificar novamente em campanha própria. A análise estática fica em jobs separados nas duas plataformas. Se surgir regressão, remover `QA_SUITE_WORKERS` do passo de cobertura e conservar os cinco controles.
