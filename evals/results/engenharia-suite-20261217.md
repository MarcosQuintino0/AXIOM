# EXP-0005 · A suíte completa com dois processos

Em 17/12/2026 comparamos a série (A) com dois processos (B) seguindo o [protocolo](../experiments/EXP-0005.md). Mantivemos todos os 184 arquivos. Instalação do consumidor e disputa por arquivos ficam na fila exclusiva. Os outros 182 podem compartilhar o tempo de execução, cada um em seu próprio processo. A seleção por impacto não controla a suíte.

## Como comparar

Cada par usou o mesmo checkout limpo, quatro processadores lógicos no GitHub, Node 24.11.1 e o lockfile `b0366f6b4ac6a919413915e254d6d06de5e870c553a74696292751e4ddb6b374`. Alternamos AB em pares ímpares e BA em pares pares. Cada par começou em uma máquina nova, cada braço em uma pasta temporária nova. O segundo braço pode aproveitar o cache do sistema. Não atribuímos essa diferença ao executor. Não houve inferência de modelo durante os braços. O tempo medido vai da abertura da pasta temporária à limpeza na versão corrigida. Fila, instalação, coleta de cobertura e envio de artefatos ficam fora desse tempo.

Comparamos hashes de listas ordenadas de arquivo, hierarquia, nome e ocorrência, além do resultado de cada caso. O ganho é a mediana de 100 × (1 − B/A) por par. O p95 é descritivo, aqui o maior tempo observado. Um par incompleto permanece visível e fica fora das estatísticas. As revisões abaixo são as executadas pelos jobs, que podem diferir dos commits que dispararam os workflows temporários.

## Primeira rodada

Em Windows local, um par de desenvolvimento com 1.305 IDs iguais levou 455,29 s em série e 237,56 s em paralelo. Na [primeira rodada remota](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50059173230), revisão `4e927b6cf173589d33c6efebfce42338fcf93460`, passaram 10 pares por sistema com os mesmos 1.305 IDs. O ganho mediano foi 30,71% no Linux e 36,66% no Windows. Mesmo assim, os 40 braços medidos deixaram entradas na pasta temporária, incluindo dados de teste. A contagem de 33 entradas por braço também incluía cache do navegador.

Um teste que interrompia o preparo reproduziu a sobra. Em seguida, o lançador passou a delimitar uma pasta por execução e a conferir a identidade dela antes da limpeza. O teste passou depois da correção e preservou o marcador externo. Encerramento forçado do processo ainda pode impedir a limpeza. Usamos os vinte pares restantes para qualificar essa correção, sem testar quatro processos.

## Coleta de cobertura

O relatório de um braço podia ser lido pelo seguinte. No Linux, a primeira comparação variou em uma linha coberta de `evidence-panel.ts`. A leitura de `coverage/coverage-final.json` pela ferramenta de engenharia impediu isolar a causa. Também havia 13/16 ramos alterados cobertos, abaixo do piso. No Windows, o coletor retornou 0/0 nos dois modos. Descartamos essas medições para a decisão. Acrescentamos casos negativos para falha do executor e perda de inventário. Na [coleta instrumental separada](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/50062797565) em `cf0cde0e4f866c86355992ff993319dbc5196715`, passamos os argumentos diretamente ao c8 e exigimos saída não vazia em diretórios separados. Essa coleta não acrescenta pares à amostra de tempo.
