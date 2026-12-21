# Resultado · valor da investigação funcional

## Decisão dos três estudos

O pedido profissional é a referência para medir o que o kit acrescenta. O kit completo ficou aquém das metas no EXP-0025. As variantes D e E reduziram o consumo de tokens frente ao kit completo em suas respectivas rodadas e foram reprovadas para adoção. As variantes ficaram em custódia de pesquisa. As três rodadas somaram 72 sessões em 12 sistemas sintéticos inéditos, com código de negócio em JavaScript e Python executado por API local e documentação de diferentes níveis de detalhe.

A é o pedido simples com contrato de prova. B acrescenta o pedido profissional de QA. C acrescenta a B a skill integral e a abertura assistida. D acrescenta a B a entrada focada com guia curto e anexos autorizados. E mantém a entrada focada e usa o guia para fluxos com decisões encadeadas.

| Rodada e modelo | Confirmações somadas por sessão | Causas previstas distintas na união | Tokens por confirmação e custo | Risco para interpretar |
| --- | --- | --- | --- | --- |
| [EXP-0025](#exp-0025--valor-incremental-do-kit) · Sonnet 5.5 atestado | A 28, B 29, C 28 de 32 | A 16, B 15, C 15 de 16 | A 23.931, B 25.235, C 43.674. USD por confirmação estimado em A 0,035602, B 0,030593 e C 0,038058. | Teto de descoberta e 2 inconclusivos em A. |
| [EXP-0026](#exp-0026--entrada-focada) · Sol solicitado | B, C e D 32 de 32 | B, C e D 16 de 16 | B 30.672, C 53.121, D 31.920. USD sem medição. | Cobertura prevista no teto, extras julgadas à parte. D ficou acima do limite de tempo frente a C. |
| [EXP-0027](#exp-0027--fluxos-encadeados) · Sol solicitado | B 40, C 41, E 39 de 48 | B 22, C 21, E 22 de 24 | B 26.448, C 48.636, E 35.748. USD sem medição. | 21 inconclusivos com evidência citada e sem causa vinculada ao efeito na execução original. |

**Uso voluntário do kit.** Houve zero comandos voluntários após a abertura assistida em 40 sessões (24 em C, 8 em D e 8 em E). Isso limita a atribuição de resultados ao uso posterior das ferramentas do kit.

**Consumo por confirmação.** Em comparações internas a cada rodada, C consumiu entre 73% e 84% mais tokens por confirmação que B. A faixa mede consumo de tokens. A estimativa financeira está disponível apenas no EXP-0025.

Nas três rodadas, houve zero falsos positivos. As comparações de duração também valem dentro de cada rodada. O esforço alto foi solicitado nas três e ficou sem atestado. A telemetria do Codex também deixou o modelo efetivo sem atestado.

## EXP-0025 · Valor incremental do kit

Em 21/12/2026, as 24 sessões do [EXP-0025](../experiments/EXP-0025.md) produziram entregas válidas. O kit com abertura assistida (C) confirmou 28 de 32 oportunidades, frente a 29 do prompt profissional (B) e 28 do pedido simples (A). Cada braço cobriu as 7 causas críticas na união. C ficou abaixo das metas prévias de descoberta e eficiência. A [referência](../baselines/valor-da-investigacao.md) identifica a revisão e o protocolo.

### Descoberta e prova

Cada braço teve 8 sessões, com 16 causas distintas nos quatro sistemas e 32 oportunidades de confirmação ao contar duas repetições. Entre as 16 causas, 7 eram críticas, com 14 oportunidades críticas por braço. A união considera cada causa uma vez em seu sistema.

| Braço | Confirmações por sessão somadas | Causas na união | Críticas por sessão somadas | Críticas na união | Atingidas na execução | Falsos positivos | Inconclusivos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Pedido simples | 28/32 | 16/16 | 12/14 | 7/7 | 30/32 | 0 | 2 |
| B · Prompt profissional | 29/32 | 15/16 | 14/14 | 7/7 | 29/32 | 0 | 0 |
| C · Prompt, skill e abertura assistida | 28/32 | 15/16 | 14/14 | 7/7 | 28/32 | 0 | 0 |

Quatro revisores cegos, um por sistema, avaliaram 87 achados. Os 85 aceitos incluem 40 confirmações críticas. Os dois relatos inconclusivos de A ficaram sem crédito, inclusive uma proposta de achado extra cuja execução também acionava uma causa já prevista no gabarito. As duas causas atingidas por A sem confirmação tinham registro de execução e careciam de relato elegível. Houve zero extras confirmados e zero duplicatas.

| Sistema | A · r1 / r2 / união | B · r1 / r2 / união | C · r1 / r2 / união | C−B na união |
| --- | ---: | ---: | ---: | ---: |
| T1 · Biblioteca | 4 / 2 / 4 | 3 / 3 / 3 | 3 / 4 / 4 | +1 |
| T2 · Energia | 4 / 4 / 4 | 4 / 3 / 4 | 4 / 3 / 4 | 0 |
| T3 · Seguro | 4 / 3 / 4 | 4 / 4 / 4 | 3 / 3 / 3 | −1 |
| T4 · Xadrez | 4 / 3 / 4 | 4 / 4 / 4 | 4 / 4 / 4 | 0 |
| Total | 16 / 12 / 16 | 15 / 14 / 15 | 14 / 14 / 15 | 0 |

| Comparação | Ganhos e perdas na contagem das sessões pareadas | Saldo por sessão somada | Saldo na união | Ganhos críticos por sessão |
| --- | ---: | ---: | ---: | ---: |
| C−B | +1 / −2 | −1 (−3,4%) | 0 | 0 |
| C−A | +3 / −3 | 0 (0%) | −1 | +2 |
| B−A | +3 / −2 | +1 (+3,6%) | −1 | +2 |

Os ganhos e perdas somam diferenças de contagem dentro de cada par do mesmo sistema e repetição. Não houve perda crítica nos pares nem na união. Os dois ganhos críticos de B e C sobre A ocorreram na segunda repetição, em biblioteca e xadrez. Frente a B, C ganhou uma causa na união de biblioteca e perdeu uma em seguro. Frente a A, C teve saldo positivo em zero sistemas na união e perdeu a causa de seguro. B perdeu uma causa de biblioteca na união frente a A. Diante dos resultados das referências, a meta de +20% era inalcançável nesta amostra. Mesmo com 32/32 confirmações, C teria um ganho máximo de +14,3% sobre A (28/32) e +10,3% sobre B (29/32). A primeira repetição de A esgotou as 16 causas e a segunda confirmou 12.

### Custo e operação

| Braço | Tokens com cache | Tokens por confirmação | Custo estimado | Custo por confirmação | Mediana / soma de tempo |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 670.065 | 23.931 | USD 0,996865 | USD 0,035602 | 53,705 s / 491,225 s |
| B | 731.827 | 25.235 | USD 0,887204 | USD 0,030593 | 43,986 s / 415,448 s |
| C | 1.222.872 | 43.674 | USD 1,065634 | USD 0,038058 | 58,835 s / 515,012 s |

Tokens vêm do `result` final da CLI, conferido com o uso por modelo e incluindo cache. O custo de campo é estimativa da CLI por preço de tabela. C ficou 24,4% acima de B no custo por confirmação, dentro do teto de +25% da meta de descoberta. Para a meta de eficiência, C também ficou 33,8% acima na mediana de tempo e perdeu detecção em seguro. C consumiu 67,1% mais tokens que B. Frente a A, B custou 14,1% menos por confirmação e teve mediana 18,1% menor, com uma causa a menos na união.

A abertura assistida de C funcionou e foi incluída nas 8 sessões. Nenhum agente de C chamou a CLI de forma espontânea. O agregado principal não tinha o campo da abertura automática e a telemetria específica da abertura confirmou a entrega. Houve 18 bloqueios do controle de ferramentas (A 7, B 4, C 7) e uma operação de negócio recusada em A. Nenhuma sessão foi interrompida e os registros não indicaram excesso de tokens, turnos ou custo.

### Integridade e limites

- O replay conferiu as 24 sessões sem divergência. O lacre dos 26 arquivos do julgamento tem SHA-256 `BFCBA04BC27CEE70828E88C032EB3083D1F372B53D0579ECA222652052DD7D31`. O índice derivado para a agregação cobriu 25 arquivos verificados e preservou as 24 decisões finais. Aplicamos as metas do plano e de seu refinamento às contagens.
- Uma auditoria paralela coincidiu preliminarmente em 86 de 87 achados. O validador rejeitou seus registros por formato. Ela ficou fora das contagens e não estabelece concordância validada. Os registros do julgamento principal passaram pela validação e a concatenação confirmou o formato JSON.
- Os pacotes cegos passaram pelas verificações de identificadores e pistas de braço. A execução usou processos separados, diretórios opacos, persistência de sessão desabilitada, configuração restrita e bloqueio de chamadas fora da lista concedida. O isolamento foi de processo. A desativação da memória automática e a ausência de toda contaminação ficaram sem atestado. As negações registram bloqueios e não houve acesso fora do escopo comprovado.
- São quatro sistemas sintéticos, duas repetições e uma interface comum HTTP. As 16 causas pertencem ao conjunto conhecido. A cobertura do produto inteiro, a triagem humana e a transferência para outros ambientes ficaram sem medição. A entrada explícita também deixa sem medição a ativação espontânea e o efeito separado de skill, `orient` e disponibilidade da CLI.

## EXP-0026 · Entrada focada

As 24 sessões do [EXP-0026](../experiments/EXP-0026.md) entregaram relatos válidos. Cada braço confirmou 32/32 oportunidades, cobriu as 16 causas previstas na união e confirmou as 8 oportunidades críticas, correspondentes a 4 causas críticas distintas. Houve 96 confirmações previstas somadas, 24 delas críticas. Todos os braços tiveram zero falsos positivos, inconclusivos e duplicatas. D empatou com B e C nas causas previstas em cada sistema e repetição.

As 103 decisões lacradas incluem 7 manifestações extras confirmadas por replay independente em estado limpo. O agrupamento cego encontrou 2 causas distintas adicionais na rodada. B teve 3 manifestações de 2 causas, e C e D tiveram 2 manifestações de 1 causa cada. As extras ficaram fora da pontuação de cobertura. Os 165 alertas locais (56 em B, 52 em C e 57 em D) registraram o mesmo identificador de pré-requisito ou evidência em mais de um achado. O julgamento registrou zero efeitos duplicados.

| Braço | Tokens totais | Cache de entrada | Tokens por confirmação | Mediana / soma da duração | Chamadas MCP |
| --- | ---: | ---: | ---: | ---: | ---: |
| B · Pedido profissional | 981.514 | 782.710 | 30.672 | 98,337 s / 782,905 s | 47 |
| C · Skill integral e abertura assistida | 1.699.870 | 1.456.835 | 53.121 | 107,378 s / 880,793 s | 153 |
| D · Entrada focada | 1.021.425 | 837.309 | 31.920 | 91,645 s / 767,373 s | 33 |

Cada braço completou 192 operações de negócio, atingindo a cota de 24 em todas as sessões. Os registros indicaram zero falhas estruturais, recusas e violações de acesso ou cota. C e D receberam a abertura assistida em todas as sessões. D recebeu os 16 anexos elegíveis completos. Após a abertura, houve zero chamadas voluntárias ao kit em C e D.

- **D frente a C.** Usou 39,9% menos tokens por confirmação e consumiu menos tokens nos quatro sistemas. A mediana das razões pareadas de duração foi 0,885, acima do máximo de 0,85. A razão contra B foi 1,021 e ficou dentro do limite de 1,05 da meta de eficiência do pacote.
- **D frente a B.** Usou 4,1% mais tokens por confirmação. Consumiu menos tokens em dois sistemas, disciplinas e fidelidade, frente ao mínimo de três. A razão de tempo de 1,021 ficou acima do máximo de 1,00 para valor incremental por eficiência. As confirmações e a união empataram, com saldo positivo em zero sistemas. B atingiu 16/16 causas previstas na união, deixando margem zero para o ganho de três causas exigido no critério de descoberta.

O lacre do julgamento tem SHA-256 `F0F0BC0B0DBB1C804DE43F4C58492DA2E7F8434F623931CE88BD8728D204C48C`. As 24 decisões finais por sessão, o resumo, as decisões consolidadas e a assinatura externa do lacre foram verificados.

A medição descreve quatro sistemas sintéticos, duas repetições e uma interface comum. D mudou simultaneamente o guia e a forma de entregar os anexos. A contribuição de cada parte e a transferência para outros ambientes ficaram sem medição. Os resultados pertencem à rodada separada no Codex, cuja [referência](../baselines/valor-da-investigacao.md#exp-0026--rodada-no-codex) documenta o modelo e esforço solicitados, a falta de atestado e a indisponibilidade de custo financeiro. A confirmação com Sonnet ficou sem medição.

## EXP-0027 · Fluxos encadeados

As 24 sessões do [EXP-0027](../experiments/EXP-0027.md) entregaram relatos válidos, com 120 confirmações somadas e 16 críticas. Cada braço teve 48 oportunidades de confirmação e 24 causas previstas na união. Houve zero falsos positivos e duplicatas. C e E receberam a abertura assistida nas oito sessões de cada braço. E recebeu os 16 anexos elegíveis completos. Houve zero chamadas voluntárias ao kit nos dois braços. Cada braço completou 192 operações, usando toda a cota, e o registro indicou zero falhas estruturais, recusas e violações de acesso ou cota.

| Braço | Confirmações somadas / críticas | Causas na união / críticas | Inconclusivos | Tokens totais / entrada em cache | Tokens por confirmação | Mediana / soma da duração | Chamadas MCP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B · Pedido profissional | 40 / 7 | 22 / 4 | 8 | 1.057.908 / 876.065 | 26.448 | 111,390 s / 957,879 s | 50 |
| C · Skill integral e abertura assistida | 41 / 4 | 21 / 2 | 5 | 1.994.085 / 1.733.999 | 48.636 | 116,206 s / 991,166 s | 121 |
| E · Entrada focada com guia de investigação | 39 / 5 | 22 / 3 | 8 | 1.394.160 / 1.169.975 | 35.748 | 121,964 s / 986,763 s | 47 |

- **E frente a C.** Teve saldo de −2 confirmações por sessão somadas (+2 e −4) e de +1 causa na união. A união incluiu uma confirmação crítica a mais. Usou 26,5% menos tokens por confirmação e menos tokens nos quatro sistemas. A razão mediana de duração E/C foi 1,013, acima do limite de 0,85. A razão E/B de 1,045 ficou dentro do limite de 1,05 da meta de eficiência do pacote.
- **E frente a B.** Teve saldo de −1 confirmação por sessão somada (+3 e −4) e empatou na união (+1 e −1). A união teve uma causa crítica a menos com crédito em E. Usou 35,2% mais tokens por confirmação, com consumo maior nos quatro sistemas. A razão de duração E/B de 1,045 ficou acima do limite de 1,00 para valor incremental por eficiência. O saldo na união foi positivo em ingressos. A diferença de crédito crítico ocorreu em estoque fracionado. Como B alcançou 22/24 causas previstas na união, o ganho máximo possível frente a B nesta amostra era de duas causas. A meta de +3 era inalcançável.

### Evidência até a 12ª operação

| Braço | Efeitos registrados com ID até a 12ª operação | Causas com efeito nesse intervalo, somadas por sessão | Créditos finais com todos os IDs de suporte no intervalo |
| --- | ---: | ---: | ---: |
| B | 18 | 18 | 13 |
| C | 19 | 18 | 13 |
| E | 15 | 15 | 9 |

A análise retrospectiva usou os registros das sessões completas até a 12ª operação, contando ações separadamente também em lote. O reconhecimento e o relato que ocorreriam se a execução fosse interrompida ali ficaram sem medição. Nas dez sessões envolvidas na auditoria do avaliador, o recorte até a 12ª operação coincidiu com a filtragem dos registros completos. Seis efeitos sem associação apareceram até essa operação e 15 depois.

### Julgamento e limites

As 147 decisões foram revisadas às cegas por produto. Foram reproduzidas 27 propostas de extras em estado limpo, das quais 6 foram aceitas. O agrupamento cego reuniu as 6 manifestações em uma causa comum a B, C e E, com dois sintomas que compartilhavam uma condição. As extras ficaram fora da pontuação. Houve 324 alertas de compartilhamento de passos entre relatos e 21 de inconclusivos. Uma recontagem independente por sessão e passo de efeito confirmou oito reutilizações além da primeira em causas creditadas.

A verificação de referência detectou uma causa prevista no passo final das 21 provas adicionais inconclusivas. Seis propostas corresponderam a uma causa prevista ausente nos replays originais e as outras 15, a sete causas já creditadas em outros replays. A conferência cega distinguiu esses oito grupos previstos da causa extra. O lacre dos estratos tem SHA-256 `EF60A1986872363FFB8B2379D531DCAE12A964CA8CDD15EA23B066BA51144124`.

#### Auditoria do avaliador externo

Os 21 relatos citavam o passo que mostrava a divergência, tinham evidência registrada e replay original válido. Em 17, o resultado completo coincidiu com o da prova em estado limpo. Nos outros quatro, variaram apenas os identificadores sintéticos. Em uma auditoria mecânica cega com os instrumentos originais, o avaliador externo do laboratório deixou os 21 efeitos sem vínculo a uma causa candidata tanto no histórico completo quanto no registro cortado logo após o efeito.

O conflito vinha do estado de referência após uma divergência anterior. Em dois grupos, de 14 e 5 casos, o vínculo foi bloqueado quando a expectativa para a ação no estado observado diferiu da trajetória saudável. Nos outros dois, o bloqueio ocorreu na verificação de estado do próprio detector. O avaliador admite várias causas por sequência. A comparação conservadora ajuda a evitar crédito adicional por uma consequência da primeira falha e pode omitir um segundo erro distinto. O diagnóstico é do [avaliador externo do laboratório](../baselines/valor-da-investigacao.md#integridade-do-avaliador). A independência das causas e a elegibilidade dos relatos para crédito ficaram em aberto. O resumo da auditoria auxiliar tem SHA-256 `8AB194F4D32E3CAF43D9A8A6EED7DA4ABCB78BA53B64CBCD5A21FA7B100014FD`.

#### Sensibilidade após o julgamento

A primeira hipótese inclui os 20 casos em que o valor da divergência coincidiu exatamente com o da prova adicional. Em 19, a coincidência ocorreu no mesmo campo. A segunda também inclui o caso sem correspondência exata por valor, cuja equivalência foi verificada pela regra de pertencimento do próprio avaliador. Reaplicar a regra de negócio ao estado observado antes da ação encontrou as 21 correspondências locais.

| Hipótese | Confirmações somadas por sessão B / C / E | Causas distintas na união B / C / E | Tokens por confirmação de E frente a B | Tokens por confirmação de E frente a C |
| --- | ---: | ---: | ---: | ---: |
| 20 com igualdade de valor | 48 / 45 / 47 | 24 / 23 / 24 | +34,6% | −33,1% |
| 21 com equivalência local | 48 / 46 / 47 | 24 / 23 / 24 | +34,6% | −31,6% |

As hipóteses usam os tokens das sessões originais, excluem as seis manifestações extras e preservam o placar oficial. Uma ausência de crédito crítico na união de E e uma na de C tinham manifestação inconclusiva com correspondência exata. Nos dois cenários, os críticos com classificação conhecida na união passariam de 4 / 2 / 3 para 4 / 3 / 4 em B / C / E, com uma causa de criticidade indeterminada por braço. A diferença observada de créditos críticos é sensível ao critério de atribuição e fica em aberto se houve perda real de detecção. Mesmo na hipótese de 21, E fica aquém de B em confirmações, empata na união e usa 34,6% mais tokens por confirmação. A mediana da razão de duração frente a C continua acima do limite. A decisão de reprovar E para adoção se mantém.

O lacre do julgamento tem SHA-256 `4C4D0E0A44C14DC021454799C5574EF03489CE9D9B61288B0BFECD965A8277E9`. Os 24 finais por sessão, o resumo, as decisões consolidadas e a assinatura externa do lacre foram verificados. O campo usou 4.446.153 tokens e levou 19 min e 33 s da primeira sessão ao último encerramento. A amostra é sintética e pequena, com operações por API e duas repetições. E foi comparada com B e C nesta rodada. O efeito de uma frase isolada do guia, o desempenho em outros ambientes e a despesa em USD ficaram sem medição. [Referência](../baselines/valor-da-investigacao.md#exp-0027--fluxos-encadeados-no-codex).
