# Resultado · observação de estados em sequência

## Decisão

O [EXP-0028](../experiments/EXP-0028.md) comparou, em 24 sessões, o pedido profissional sem dica (A), com a dica H2 de observar o estado antes e depois de cada ação (B) e com a dica mais o delta automático de estado na visão padrão sem script (C). A e C confirmaram 24 de 24 causas previstas na união e 47 de 48 oportunidades somadas por sessão. B confirmou 21 de 24 e 41 de 48. Houve zero falsos positivos, extras e duplicatas.

O resultado não prova superioridade de B nem de C. A atingiu o teto da união, e o ganho possível de C sobre A foi de zero causas. O saldo de +3 de C sobre B reflete as três causas que B deixou sem crédito, e a integridade não permitiu atribuir o efeito ao delta. Somente 2 de 8 sessões de C receberam o delta automático na visão padrão. C foi rejeitado em laboratório, e o protótipo não tem código neste repositório. As três causas a menos de B não são atribuíveis à dica.

Este registro cobre apenas o EXP-0028. O piloto descartável T0, o smoke de C e as ocorrências repetidas entre sessões não contam como causas. As 24 causas são seis por sistema, e as contagens por sessão são oportunidades de confirmação.

## Descoberta e prova

Cada braço teve 8 sessões, com 6 causas previstas e 1 crítica em cada um dos quatro sistemas. Todas as 24 tentativas entregaram relato válido, sem falha estrutural, relato vazio ou sessão sem operação.

| Braço | Confirmações por sessão somadas | Causas na união | Críticas por sessão somadas | Críticas na união | Atingidas na união | Falsos positivos | Inconclusivos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Pedido profissional | 47/48 | 24/24 | 8/8 | 4/4 | 24 | 0 | 0 |
| B · A e dica H2 | 41/48 | 21/24 | 8/8 | 4/4 | 23 | 0 | 3 |
| C · B e delta automático | 47/48 | 24/24 | 8/8 | 4/4 | 24 | 0 | 0 |

Os relatos somaram 47 em A, 44 em B e 47 em C. Os 135 aceitos incluem as 24 confirmações críticas. Os três inconclusivos de B ficaram sem crédito, e todos os braços tiveram zero extras e zero duplicatas.

| Sistema | A · r1 / r2 / união | B · r1 / r2 / união | C · r1 / r2 / união |
| --- | ---: | ---: | ---: |
| T1 | 6 / 6 / 6 | 6 / 6 / 6 | 6 / 6 / 6 |
| T2 | 6 / 6 / 6 | 5 / 4 / 5 | 6 / 6 / 6 |
| T3 | 6 / 5 / 6 | 5 / 5 / 5 | 6 / 5 / 6 |
| T4 | 6 / 6 / 6 | 5 / 5 / 5 | 6 / 6 / 6 |
| Total | 24 / 23 / 24 | 21 / 20 / 21 | 24 / 23 / 24 |

A primeira repetição de A e de C, com uma sessão por sistema, já esgotou as 24 causas.

| Comparação | Saldo na união | Sistemas com saldo positivo | Saldo crítico na união | Repetição 1 / 2 |
| --- | ---: | ---: | ---: | ---: |
| C−B | +3 (24 contra 21) | 3 (T2, T3 e T4) | 0 | +3 / +3 |
| C−A | 0 (24 contra 24) | 0 | 0 | 0 / 0 |
| B−A | −3 (21 contra 24) | 0 | 0 | −3 / −3 |

**Perdas de B.** Frente a A e C, B ficou sem uma causa em cada um de T2, T3 e T4. Em T2 e T4, a causa foi atingida na execução e permaneceu sem crédito. B teve 4 ocorrências por sessão de causa atingida sem crédito, em 2 causas distintas, e 3 relatos inconclusivos (2 em T2 e 1 em T4). Em T3, nenhuma sessão de B atingiu a causa. Não se atribui essa perda à dica: são duas sessões por sistema, o esforço não foi atestado e não houve medição do mecanismo. A diferença B−A é descritiva.

## Metas e margem

**Primária.** O placar rigoroso deu `nao_atribuido` nos dois comparadores, porque o esforço ficou sem atestado em 24 sessões. Os números ficaram assim:

- **Contra B.** Com B em 21/24, o ganho de três causas era matematicamente possível. C alcançou o ganho mínimo e teve saldo positivo em três sistemas, acima do mínimo de dois. Os critérios de preservação da meta primária foram atendidos. O próprio 24/24 de C acionou o veto conservador, que marca `margem_insuficiente` se qualquer braço da comparação atingir pelo menos 22/24.
- **Contra A.** Ganho líquido de zero causas e nenhum sistema com saldo positivo. Como A atingiu 24/24, a margem matemática para ganho era zero e a meta de três causas era inalcançável nesta amostra.

**Secundária.** Não atingida nos dois comparadores. Os custos pareados aparecem abaixo. Os tokens por confirmação de C ficaram 1,7% acima dos de B e 6,2% acima dos de A, longe da redução exigida de 25%. A mediana das razões de duração ficou dentro do limite de 1,05. O custo estimado por confirmação de C foi 11,8% menor que o de B e 1,1% maior que o de A, e portanto piorou frente a A. Como a eficiência não encerra a busca por descoberta, não há aprovação por esse caminho.

**Descritivo da configuração solicitada.** O alias descritivo se aplica porque a única ressalva de integridade é a falta uniforme do esforço reportado, com Sonnet 5.5 e esforço `high` solicitados. Ele usa os mesmos critérios, não permite atribuição causal e não altera o placar rigoroso. O resultado foi `margem_insuficiente` na primária, nos dois comparadores, e `nao_atingida` na secundária.

## Exposição ao tratamento

| Uso medido | A | B | C |
| --- | ---: | ---: | ---: |
| Chamadas de `transacionar` (com sucesso / com erro) | 19 (18 / 1) | 18 (18 / 0) | 21 (20 / 1) |
| Chamadas de `consultar` | 1 | 1 | 2 |
| Chamadas de `relatar` | 8 | 8 | 8 |
| Chamadas de `transacionar` com script | 12 | 14 | 12 |
| Chamadas com resumo curto e sem script | 7 | 4 | 4 |
| Chamadas com a visão padrão e sem script | 0 | 0 | 5 |
| Sessões com script em `transacionar` | 8/8 | 7/8 | 6/8 |
| Sessões que usaram só a visão padrão | 0 | 0 | 2 |

A visão padrão de A e B era o estado integral, e nenhuma chamada a usou sem script. As sessões de C que receberam o delta, uma de T3 e uma de T4, usaram só a visão padrão. Foram 5 chamadas bem-sucedidas de `transacionar` sem script, 3 em T3 e 2 em T4, que executaram 12 e 9 operações nessas sessões, respectivamente. As outras seis sessões de C usaram script ou resumo curto e não viram o delta. O coordenador recontou os eventos diretamente após o lacre da avaliação: em `events.jsonl`, status `ok`, visão `default` e sem script, com as chamadas de `transacionar` cruzadas ao manifesto. A unidade de análise deste registro é a sessão.

A comparação mantém todas as sessões de C, por intenção de uso, sem excluir quem não recebeu a apresentação. Ela não mede se o delta foi lido ou ajudou, e C−B não pode ser atribuído ao delta. A dica H2 chegou a B e a C no pedido, mas a telemetria não mede se foi seguida. Nos três braços, os agentes usaram scripts próprios com frequência.

## Janelas de 6, 12, 18 e 24 operações

Análise auxiliar posterior ao julgamento. Não é uma nova contagem de créditos nem reconhecimento em tempo real. Cada operação de um lote conta separadamente. Duas medidas valem para as causas creditadas:

- **Efeito alcançado.** O passo de efeito da causa creditada tem ordem até a janela.
- **Suporte na janela.** O maior passo citado no achado creditado tem ordem até a janela, isto é, a prova completa já estava na janela.

Soma por sessão (créditos finais: A 47, B 41, C 47):

| Braço | Efeito alcançado 6 / 12 / 18 / 24 | Suporte na janela 6 / 12 / 18 / 24 |
| --- | ---: | ---: |
| A | 19 / 38 / 46 / 47 | 17 / 38 / 46 / 47 |
| B | 18 / 33 / 39 / 41 | 16 / 33 / 39 / 41 |
| C | 19 / 39 / 43 / 47 | 18 / 38 / 43 / 47 |

União por sistema, somada nos quatro sistemas (máximo 24):

| Braço | Efeito alcançado 6 / 12 / 18 / 24 | Suporte na janela 6 / 12 / 18 / 24 |
| --- | ---: | ---: |
| A | 12 / 22 / 24 / 24 | 11 / 22 / 24 / 24 |
| B | 13 / 19 / 21 / 21 | 12 / 19 / 21 / 21 |
| C | 12 / 21 / 23 / 24 | 12 / 21 / 23 / 24 |

Efeito alcançado na união por sistema (6 / 12 / 18 / 24):

| Sistema | A | B | C |
| --- | ---: | ---: | ---: |
| T1 | 3 / 6 / 6 / 6 | 4 / 6 / 6 / 6 | 4 / 6 / 6 / 6 |
| T2 | 1 / 4 / 6 / 6 | 2 / 4 / 5 / 5 | 1 / 3 / 5 / 6 |
| T3 | 3 / 6 / 6 / 6 | 3 / 4 / 5 / 5 | 3 / 6 / 6 / 6 |
| T4 | 5 / 6 / 6 / 6 | 4 / 5 / 5 / 5 | 4 / 6 / 6 / 6 |

Na janela de 24, os totais coincidem com os créditos finais. Na união, A esteve à frente de C ou empatou em todas as janelas, e C só alcançou as 24 causas na última. Na soma por sessão, C ficou à frente de A em 12 operações (39 contra 38 de efeito) e atrás em 18 (43 contra 46), sem vantagem consistente. B alcançou 13 causas na união até a 6ª operação, uma a mais que A e C, mas estagnou em 21. Atingir o efeito na janela não prova reconhecimento, e o relato sob interrupção ficou sem medição.

Os totais por sessão somam ocorrências e não causas distintas. A união por sistema conta cada causa uma vez.

## Custo e operação

| Braço | Tokens com cache | Tokens por confirmação | Custo de tabela | Custo por confirmação | Mediana / soma de duração | Operações |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 537.792 | 11.442 | USD 0,759555 | USD 0,016161 | 45,151 s / 366,816 s | 112 |
| B | 489.669 | 11.943 | USD 0,759446 | USD 0,018523 | 41,947 s / 360,912 s | 113 |
| C | 571.120 | 12.151 | USD 0,767834 | USD 0,016337 | 42,070 s / 352,272 s | 108 |

Os tokens incluem entrada, saída e cache. Em A foram 70 de entrada, 39.810 de saída, 418.034 de leitura e 79.878 de criação de cache. Em B, 62, 39.791, 368.680 e 81.136. Em C, 72, 38.087, 447.442 e 85.519. O custo é a estimativa da CLI por preço de tabela, sem compra e sem relação com a assinatura. As 24 sessões somaram 1.598.581 tokens e USD 2,286835 de tabela.

| Mediana das 8 razões pareadas | Duração | Tokens | Custo de tabela |
| --- | ---: | ---: | ---: |
| C/B | 0,993 | 1,254 | 0,987 |
| C/A | 0,953 | 1,042 | 1,018 |
| B/A | 0,972 | 0,907 | 1,013 |

Nenhuma sessão atingiu a cota de 24 operações. O máximo foi 23 e houve zero excessos de cota, términos por teto, permissões negadas e ferramentas inesperadas. A teve uma chamada de `transacionar` com erro em T4 e C teve uma em T4. Os custos de erro foram mantidos. A janela de campo, da primeira `startedAt` ao último `finishedAt` da telemetria, foi de 384,585 s corridos, incluindo intervalos. Ela não equivale às durações somadas da tabela de custo nem a outras etapas do estudo. Os avisos adicionais da CLI e o tempo de parede por etapa ficaram sem medição neste registro.

## Integridade e limites

- O placar registra como verificados os lacres do manifesto, das listas, da custódia, da rodada e dos créditos. O manifesto tem SHA-256 `0200b04adc5efa9acffc31e12940cdaa82a1292a3bc416c86b7d4c66d678506f`. O lacre de sessões tem `ED6BE68037122F61D3516A2D2D62FECAEF1BF1C2CC564A4E5491C0770C75EE0B`. O lacre do julgamento tem `044b10c83048990a7c0541c8655a6d6277c9d79b10f95656b0c43ce5f777ee63`.
- A CLI 2.1.351 identificou o modelo e não devolveu o esforço. A integridade ficou não atestada por esse motivo nas 24 sessões, sem outra ressalva e com uma única versão da CLI. No piloto havia 7 plugins registrados, zero skills e um único MCP local com três ferramentas. Isso não prova isolamento absoluto.
- O universo vem do plano, com 6 causas e 1 crítica por sistema. A chave privada não foi lida, e causas nunca atingidas por nenhum braço não são identificáveis.
- Duas análises sustentam estes números. O placar rigoroso depende dos créditos lacrados, do universo previsto e da telemetria da CLI, e não permitiu atribuir efeitos. O custo é estimativa de tabela, e a entrega do delta é uma recontagem direta dos eventos feita pelo coordenador. A análise de janelas é posterior ao julgamento, parte dos mesmos créditos e não mede reconhecimento nem relato sob interrupção. Nenhuma mede a leitura do delta nem o efeito de uma frase isolada da dica.
- São quatro sistemas sintéticos, duas repetições, uma interface local JavaScript e um teto de descoberta que o piloto já indicava. A transferência para outros produtos, para interface real ou para serviços de terceiros ficou sem medição. Medição limitada, sem alegação de excelência.
