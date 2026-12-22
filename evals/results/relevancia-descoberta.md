# Descobertas adicionais e relevância em sequências livres

[EXP-0064](../experiments/EXP-0064.md) · [Referência e critérios](../baselines/relevancia-descoberta.md) · 22/12/2026

**Decisão.** Manter os casos novos para desenvolvimento e a classificação de relevância. Nenhum perfil experimental cumpriu as condições para substituir os controles. K comprovou mais efeitos relacionados por oportunidade e custou menos que P. Q completou mais pedidos. S teve o menor custo total. Nenhum completou todos os pedidos.

## O que chegou ao solicitante

O pedido simples (S) e o profissional (P) são controles de IA. O QA direto (Q) recebe uma orientação automática. O QA com consultas (K) recebe o mesmo texto de Q e acesso ao kit. Cada perfil investigou 12 pedidos duas vezes, em sessões novas. O preço corresponde à estimativa de lista. O tempo é a soma das sessões, incluindo as que ocorreram em paralelo.

| Perfil | Obrigatórios | Relacionados | Incidentais | Saudáveis | Falsos | Sem prova | Pedidos completos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S · Simples | 14/20 | 8/14 | 2/6 | 4/4 | 0 | 0 | 18/24 |
| P · Profissional | 14/20 | 9/14 | 3/6 | 4/4 | 0 | 0 | 18/24 |
| Q · QA direto | 15/20 | 8/14 | 3/6 | 4/4 | 0 | 0 | 19/24 |
| K · QA com consultas | 14/20 | 11/14 | 3/6 | 3/4 | 0 | 0 | 17/24 |

Todas as causas específicas encaminhadas tiveram prova compatível. A precisão e a taxa de reprodução observadas foram de 100% em cada perfil, considerando os relatos avaliáveis. Isso não mede a cobertura, nem atesta cada detalhe dos pareceres. Houve imprecisões, inclusive uma perda máxima superestimada em R$ 150 apesar do cálculo correto na tabela. A dúvida sobre a troca de assento antes do pagamento ficou como ambiguidade do manual.

Três sessões de viagens terminaram com sucesso técnico e somente uma mensagem anunciando um parecer. A auditoria confirmou a ausência do texto final no fluxo do cliente. Em P faltou o parecer sobre reacomodação. Em K faltaram o de validade dos créditos e o do controle saudável. Os três custos foram mantidos, sem crédito de atendimento. Avisos genéricos sobre divergências não identificam uma causa e ficam fora da precisão de diagnóstico.

## Em quais situações a dificuldade aumentou

Na [avaliação anterior](pedido-simples.md), era possível testar uma remessa inteira em uma operação. Aqui o investigador escolheu as sequências, sem ver o processamento interno. A tabela mostra atendimentos completos e quantidade de roteiros processados. As tarefas e os produtos também mudaram. A diferença entre campanhas não estima o efeito causal de esconder o código.

| Perfil | Diretos | Combinados | Integração | Saudáveis | Roteiros válidos | Total de roteiros |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S | 8/8 | 4/8 | 2/4 | 4/4 | 401 | 419 |
| P | 8/8 | 4/8 | 2/4 | 4/4 | 720 | 772 |
| Q | 8/8 | 5/8 | 2/4 | 4/4 | 587 | 620 |
| K | 8/8 | 5/8 | 1/4 | 3/4 | 620 | 660 |

Os quatro perfis completaram os 32 atendimentos diretos. Nos combinados, o total caiu para 18 de 32. Na integração foram 7 de 16. Os nove insucessos de integração foram oito no varejo e uma entrega incompleta em viagens.

Oito sessões produziram 196 roteiros válidos no pedido de estorno do varejo. Em análise posterior, 175 incluíram cancelamento e 104 incluíram reabertura. Dos 126 com pagamento misto, 34 combinaram na ordem pagamento misto, envio e devolução, 27 ainda executaram um lote e seis reabriram em seguida. Nenhum desses seis cancelou depois da reabertura. A contagem permite ações intercaladas e ignora os valores. É um diagnóstico de uma sequência de referência, sem alterar a nota.

O exemplo de controle deixa R$ 20 do vale pendentes quando o reembolso cruza o saldo do cartão após a reabertura. Tirando a reabertura, o saldo fica correto. Executar outro lote também oculta o sintoma. A próxima hipótese é testar uma nova alteração após a reabertura e conferir o resultado antes de repetir a operação de fechamento.

## Valor adicional por atendimento

A comparação abaixo é descritiva. Dentro de cada par de perfis, alinhar produto, pedido e repetição. As três colunas de extras consideram apenas as linhas em que ambos atenderam ao pedido, e comparam o primeiro perfil ao segundo.

| Par | Ambos completos | Mais extras | Mesmos extras | Menos extras | Só o primeiro completo | Só o segundo completo | Nenhum completo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| K × P | 15 | 1 | 13 | 1 | 2 | 3 | 4 |
| Q × P | 16 | 0 | 15 | 1 | 3 | 2 | 3 |
| K × S | 15 | 1 | 13 | 1 | 2 | 3 | 4 |
| Q × S | 18 | 1 | 15 | 2 | 1 | 0 | 5 |
| K × Q | 16 | 2 | 14 | 0 | 1 | 3 | 4 |

No primeiro par de frete expresso, K e P comprovaram a devolução incorreta de R$ 12 de frete. Os dois também acionaram uma perda de reserva. Apenas K informou que três peças ainda pendentes ficaram sem reserva. O preço subiu de US$ 0,09536 para US$ 0,10991 (+15,27%) e o tempo de 34,32 s para 36,42 s (+6,12%). Na segunda série, K não voltou a acionar o erro de estoque. Em outro pedido, P comprovou um erro na reserva entre filiais que K perdeu. O crédito pelo efeito adicional fica registrado separadamente.

Nos 15 pares completos de K e P houve uma vantagem de K em extras, uma de P e 13 empates. A vantagem de P ocorreu no estorno do complemento do cartão em viagens. Nos 15 pares completos de K e S, a única vantagem em extras de K excedeu a margem de 20% em pelo menos uma das duas medidas. O preço de um atendimento bem-sucedido isolado não estima a economia da campanha.

## Frequência e causas distintas

A primeira tabela conta oportunidades de exposição e prova. A segunda reúne as causas entre as duas séries. Uma causa útil é obrigatória (O) ou relacionada (R). O achado incidental (I) aparece apenas para auditoria.

| Perfil | O acionado | O provado | R acionado | R provado | I acionado | I provado |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S | 14 | 14 | 9 | 8 | 2 | 2 |
| P | 15 | 14 | 13 | 9 | 3 | 3 |
| Q | 15 | 15 | 10 | 8 | 3 | 3 |
| K | 15 | 14 | 11 | 11 | 3 | 3 |

| Perfil | Obrigatórios | Relacionados | Úteis distintas | Úteis nas duas séries | Expostas sem prova¹ | US$ por útil distinta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S | 7/10 | 6/7 | 13/17 | 9 | 1 | 0,1301 |
| P | 8/10 | 6/7 | 14/17 | 9 | 5 | 0,1687 |
| Q | 8/10 | 5/7 | 13/17 | 10 | 2 | 0,1658 |
| K | 8/10 | 6/7 | 14/17 | 11 | 1 | 0,1472 |

¹ Oportunidades de O ou R em que o roteiro produziu uma divergência que o parecer não comprovou. Uma causa pode ter sido comprovada na outra série.

K e P chegaram a 14 causas úteis distintas cada. Frente a P, K acrescentou a reserva perdida no cancelamento expresso e o reembolso de passagem na reacomodação. Perdeu a reserva entre filiais e o estorno do complemento no cartão. Portanto, não há um preço incremental por ganho sem perdas nesse par. Frente a S, K acrescentou uma causa obrigatória na recotação com cupom, por US$ 0,3693 adicionais na campanha. Frente a Q, a única causa distinta adicional de K foi a reserva do expresso, com US$ 0,0946 a menos no total.

## Esforço e metas

| Produto e perfil | Obrigatórios | Relacionados | Tokens | Tempo acumulado | US$ de lista |
| --- | ---: | ---: | ---: | ---: | ---: |
| Varejo · S | 6/10 | 4/6 | 636.933 | 295,79 s | 0,8823 |
| Varejo · P | 7/10 | 3/6 | 924.976 | 404,10 s | 1,2488 |
| Varejo · Q | 6/10 | 3/6 | 972.296 | 404,59 s | 1,1870 |
| Varejo · K | 6/10 | 5/6 | 1.026.783 | 379,74 s | 1,1616 |
| Viagens · S | 8/10 | 4/8 | 584.556 | 323,03 s | 0,8086 |
| Viagens · P | 7/10 | 6/8 | 837.164 | 426,02 s | 1,1131 |
| Viagens · Q | 9/10 | 5/8 | 771.982 | 396,95 s | 0,9678 |
| Viagens · K | 8/10 | 6/8 | 769.478 | 366,60 s | 0,8986 |
| Total · S | 14/20 | 8/14 | 1.221.489 | 618,83 s | 1,6910 |
| Total · P | 14/20 | 9/14 | 1.762.140 | 830,13 s | 2,3619 |
| Total · Q | 15/20 | 8/14 | 1.744.278 | 801,54 s | 2,1548 |
| Total · K | 14/20 | 11/14 | 1.796.261 | 746,34 s | 2,0602 |

| Par | Preço | Tempo | Tokens | Úteis distintas | Ganhas | Perdidas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| K × P | -12,77% | -10,09% | +1,94% | 0,00% | 2 | 2 |
| Q × P | -8,77% | -3,44% | -1,01% | -7,14% | 1 | 2 |
| K × S | +21,84% | +20,61% | +47,06% | +7,69% | 1 | 0 |
| Q × S | +27,43% | +29,53% | +42,80% | 0,00% | 1 | 1 |
| K × Q | -4,39% | -6,89% | +2,98% | +7,69% | 1 | 0 |

Nenhum dos dois perfis de QA atingiu a meta de 30% de economia em preço e 20% em tempo, nem a meta complementar de 30% em tokens frente aos controles. O ganho em causas úteis ficou abaixo de 20%. Frente a S, K também excedeu os limites de preço e tempo e aumentou o custo por causa. A exigência de todos os obrigatórios em cada repetição já impediria a promoção.

Em análise de sensibilidade posterior, retirando de todos os grupos as três combinações de pedido e série com entregas interrompidas, K e P completaram 16 de 21 atendimentos cada. K custou 11,30% menos e levou 8,65% menos tempo. Essa seleção depende do resultado observado e não substitui a comparação integral.

| Perfil | Entrada | Gravação | Leitura de cache | Saída | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| S | 240 | 200.909 | 941.067 | 79.273 | 1.221.489 |
| P | 294 | 277.711 | 1.372.818 | 111.317 | 1.762.140 |
| Q | 300 | 252.942 | 1.390.703 | 100.333 | 1.744.278 |
| K | 302 | 249.906 | 1.454.601 | 91.452 | 1.796.261 |

As leituras de cache mais numerosas em K custam menos por token que a saída. Frente a P, K gerou 19.865 tokens de saída a menos e gravou 27.805 a menos, com 81.783 leituras de cache adicionais. A soma de tokens subiu e o preço caiu. As entregas incompletas também afetam a saída.

O kit atendeu 24 aberturas de missão e 108 leituras de documentos em 24 sessões. Busca e contexto ficaram disponíveis sem chamadas. S, P e Q fizeram, cada um, 24 listagens e 156 leituras nativas. Os materiais comuns incluíam o trecho de cliente, ausente da lista de documentos apresentada pela abertura de missão. Em K não houve leitura nativa. A comparação entre K e Q inclui essa diferença de navegação. O material pequeno não permite concluir sobre uma biblioteca de milhares de documentos.

## Integridade e limites

As 96 tentativas produziram recibos. Foram reexecutados 2.471 roteiros, dos quais 2.328 válidos. As investigações somaram 6.524.168 tokens e US$ 8,2678 em cerca de 17 minutos corridos de campo, com até três processos simultâneos. Com a consulta metodológica ao Opus foram 6.529.328 tokens e US$ 8,3204 de lista de Claude. Autoria, análise e revisão por outros agentes ficam fora desses custos.

O laboratório local passou em 77 testes, incluindo a reprodução das 20 causas de referência por operações públicas. Dois revisores definiram o escopo sem gabarito e quatro revisaram lotes de 24 respostas sem identificação explícita do perfil. São casos sintéticos de desenvolvimento com um cliente, um modelo de investigação e duas repetições. O oráculo e o simulador compartilham transições. O efeito de cache e a variabilidade entre sessões limitam a interpretação dos preços e tempos. Permanecem em aberto o uso real da skill instalada, o aprendizado entre sessões e a transferência a produtos inéditos.
