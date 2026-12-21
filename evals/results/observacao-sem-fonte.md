# Resultado parcial · Observação de estados sem acesso à fonte

O [EXP-0029](../experiments/EXP-0029.md) planejou 24 sessões em oito blocos. Foram 21 tentativas iniciadas, com 20 entregas. Uma chamada de ferramenta inesperada no braço C foi bloqueada antes de qualquer operação, e as três sessões do bloco seguinte ficaram sem início. O nome da ferramenta ficou desconhecido. A análise principal mantém a tentativa abortada com zero de ativação e confirmação e custo de tabela desconhecido. A CLI 2.1.351 confirmou Sonnet 5.5 e deixou o esforço efetivo sem atestado, com `high` solicitado em todos os braços. Os resultados são descritivos.

## Ativação e confirmação

Cada tentativa iniciada representa seis oportunidades previstas. A oportunidade é uma ocorrência por sessão e causa. A ativação exige que a sessão alcance o efeito revelador conforme o replay avaliado. Uma confirmação exige evidência suficiente e crédito exato. A união por sistema conta uma vez cada causa, mesmo quando aparece em várias sessões.

| Recorte | Tentativas / entregas | Oportunidades | Acionadas | Confirmadas | Sem ativação | Acionadas sem crédito | Distintas acionadas / confirmadas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Principal parcial | 21 / 20 | 126 | 47 | 45 | 79 | 2 | 14 / 14 |
| Todas as entregas | 20 / 20 | 120 | 47 | 45 | 73 | 2 | 14 / 14 |
| Seis blocos completos | 18 / 18 | 108 | 43 | 41 | 65 | 2 | 14 / 14 |

| Recorte | Braço | Tentativas / entregas | Acionadas / confirmadas | Sem ativação / ativadas sem crédito | Distintas acionadas / confirmadas | Críticas por sessão / distintas na união |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Principal parcial | A | 7 / 7 | 16 / 15 | 26 / 1 | 10 / 10 | 2 / 2 |
| Principal parcial | B | 7 / 7 | 16 / 15 | 26 / 1 | 12 / 12 | 1 / 1 |
| Principal parcial | C | 7 / 6 | 15 / 15 | 27 / 0 | 10 / 10 | 2 / 1 |
| Todas as entregas | A | 7 / 7 | 16 / 15 | 26 / 1 | 10 / 10 | 2 / 2 |
| Todas as entregas | B | 7 / 7 | 16 / 15 | 26 / 1 | 12 / 12 | 1 / 1 |
| Todas as entregas | C | 6 / 6 | 15 / 15 | 21 / 0 | 10 / 10 | 2 / 1 |
| Seis blocos completos | A | 6 / 6 | 14 / 13 | 22 / 1 | 10 / 9 | 2 / 2 |
| Seis blocos completos | B | 6 / 6 | 14 / 13 | 22 / 1 | 11 / 10 | 1 / 1 |
| Seis blocos completos | C | 6 / 6 | 15 / 15 | 21 / 0 | 10 / 10 | 2 / 1 |

Nos três recortes, houve zero falsos positivos, extras, inconclusivos e duplicatas nos julgamentos lacrados. As ativações e confirmações de críticas coincidem nas contagens acima. Somando os braços, houve cinco ocorrências críticas confirmadas e duas críticas distintas de quatro previstas na união em cada recorte. **Dez das 24 causas distintas previstas ficaram sem ativação em qualquer das 20 entregas.** As 14 restantes tiveram pelo menos uma ativação e uma confirmação. Duas ocorrências ativadas ficaram sem crédito em suas sessões.

### Uniões por sistema

Cada célula mostra causas distintas acionadas e confirmadas, na ordem. Os números dos sistemas servem apenas para a agregação anônima.

| Sistema | Principal e entregas A | Principal e entregas B | Principal e entregas C | Seis blocos A | Seis blocos B | Seis blocos C | União dos braços em cada recorte |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2 / 2 | 2 / 2 | 2 / 2 | 2 / 1 | 1 / 0 | 2 / 2 | 2 / 2 |
| 2 | 1 / 1 | 2 / 2 | 2 / 2 | 1 / 1 | 2 / 2 | 2 / 2 | 3 / 3 |
| 3 | 3 / 3 | 4 / 4 | 2 / 2 | 3 / 3 | 4 / 4 | 2 / 2 | 5 / 5 |
| 4 | 4 / 4 | 4 / 4 | 4 / 4 | 4 / 4 | 4 / 4 | 4 / 4 | 4 / 4 |

## Consumo e tempo de campo

A estimativa monetária vem da CLI por preço de tabela. Tokens incluem entrada, saída, leitura e criação de cache. A duração individual inclui o preparo. A janela de campo vai do menor `startedAt` ao maior `finishedAt`, incluindo intervalos entre blocos. O tempo de autoria, piloto, revisão e conferência ficou sem medição nesta apuração.

| Recorte | Tokens observados | Custo de tabela conhecido | Soma / mediana da duração | Janela de campo | Operações |
| --- | ---: | ---: | ---: | ---: | ---: |
| Principal parcial | 1.586.533 | USD 2,1832058 em 20 de 21 | 1.029,581 / 46,600 s | 388,585 s | 478 |
| Todas as entregas | 1.578.914 | USD 2,1832058 | 1.020,741 / 47,598 s | 388,585 s | 478 |
| Seis blocos completos | 1.463.047 | USD 2,0298752 | 939,371 / 49,144 s | 347,258 s | 430 |

| Recorte | Braço | Tokens observados | USD conhecido | Tokens / USD por confirmação | Soma / mediana da duração | Operações |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Principal e entregas | A | 547.849 | 0,7060020 | 36.523 / 0,047067 | 360,820 / 45,218 s | 166 |
| Principal e entregas | B | 576.857 | 0,7704465 | 38.457 / 0,051363 | 369,060 / 48,596 s | 168 |
| Principal parcial | C | 461.827 | 0,7067573 em 6 de 7 | Sem medição | 299,701 / 44,468 s | 144 |
| Todas as entregas | C | 454.208 | 0,7067573 | 30.281 / 0,047117 | 290,861 / 47,080 s | 144 |
| Seis blocos completos | A | 494.092 | 0,6354440 | 38.007 / 0,048880 | 319,589 / 51,727 s | 142 |
| Seis blocos completos | B | 514.747 | 0,6876739 | 39.596 / 0,052898 | 328,921 / 53,717 s | 144 |
| Seis blocos completos | C | 454.208 | 0,7067573 | 30.281 / 0,047117 | 290,861 / 47,080 s | 144 |

A tentativa abortada durou 8,840 s e registrou 7.619 tokens parciais obtidos de mensagens do assistente. A parcela observada teve 2 tokens de entrada, 7 de saída, 7.194 de leitura de cache e 416 de criação de cache. O custo e o total definitivo de tokens de C na amostra principal ficaram sem medição. O resumo mantém o custo conhecido e o uso parcial visíveis.

Nos seis blocos completos, as medianas de duração pareada foram 0,879 para C/B, 0,943 para C/A e 1,026 para B/A. Os tokens por confirmação de C ficaram cerca de 20,3% abaixo de A e 23,5% abaixo de B, aquém da redução exigida de 25% frente a cada referência. O custo de tabela por confirmação nos blocos completos pode ser lido na tabela. As contagens de críticas e causas distintas também fazem parte da meta de eficiência.

Dezoito das 21 tentativas atingiram 24 operações, sendo 16 nos seis blocos completos. Houve oito chamadas de `transacionar` com erro, quatro em A e quatro em B, sem excesso da cota de operações, término por teto ou permissão negada registrada. A tentativa interrompida teve uma chamada inesperada bloqueada.

## Exposição e uso de scripts

| Recorte | Braço | Chamadas de `transacionar` | Chamadas com script | Sessões com script | Operações em chamadas com script |
| --- | --- | ---: | ---: | ---: | ---: |
| Principal e entregas | A | 28 | 16 | 7 | 92 |
| Principal e entregas | B | 30 | 28 | 7 | 159 |
| Principal e entregas | C | 18 | 6 | 3 | 48 |
| Seis blocos completos | A | 25 | 14 | 6 | 76 |
| Seis blocos completos | B | 27 | 25 | 6 | 135 |
| Seis blocos completos | C | 18 | 6 | 3 | 48 |

Nas seis entregas de C, houve exposição em 144 de 144 operações, sendo 40 deltas na visão padrão, 102 anexos completos e 2 anexos parciais. Duas sessões receberam algum delta padrão, cinco algum anexo completo e duas algum anexo parcial. Uma sessão pode receber mais de um formato. A tentativa abortada de C executou zero operações. O registro de entrega mede exposição e mantém sem medição a leitura do conteúdo pelo agente.

## Integridade e limites

| Lacre | SHA-256 |
| --- | --- |
| Manifesto | `be670f0c6b25a93dcba8bb68b9cc5feb9b7a62c1b9ac9088691e58beb9ae3085` |
| Rodada | `8fd84932b13c12caed3155d08766f65acf801a9c20574c1cf6032e9b23248c06` |
| Decisões e créditos | `5d114c7fe285c6de7a749288470845c11009ce3b41491e77bb48ca45f53d8101` |
| Pacotes de julgamento | `67bbf18f97493bccc1b16116cbf889483e738d646326e6445a77fe91f98a286c` |

A conferência independente validou 130 registros do lacre da rodada, 8 de decisões e créditos e 21 do lacre dos pacotes. Os créditos por sessão foram cruzados com o manifesto e com os metadados de entrega. O diagnóstico manteve privados os nomes dos produtos, as causas, os identificadores das sessões, os registros de execução, os conteúdos dos pacotes e as chaves de julgamento. Arquivos protegidos referidos nos lacres foram usados somente para conferência de hash.

Três sessões sem início ficaram fora dos denominadores. A amostra de 20 entregas inclui duas sessões sem a terceira do mesmo bloco. A análise exploratória em seis blocos exclui o bloco da interrupção por completo. A interrupção, o custo desconhecido e o esforço sem atestado limitam a avaliação das metas. A grade fica como diagnóstico desta amostra sintética, sem atribuição causal ou vencedor.
