# Triagem complementar de divergências entre versões

O [EXP-0032](../experiments/EXP-0032.md) reduziu de 108 para 21 os casos encaminhados à revisão e preservou as oito causas com sinal mecânico. O controle que priorizou uma ocorrência por operação alcançou as mesmas oito causas nas 32 sementes. A revisão cega dos 21 representantes acrescentou duas causas às 18 do pedido profissional comum e uma às 20 da união dos três braços do [EXP-0030](trajetorias-anteriores.md). O agrupador ficou reprovado em laboratório porque a vantagem mecânica exigida era de pelo menos uma causa sobre o melhor controle de mesma cota.

## Histórico e fila

O estudo reexecutou os 240 episódios completos em cada versão, nos mesmos quatro sistemas sintéticos dos EXP-0030 e EXP-0031. Das 24 causas catalogadas, dez foram acionadas em algum passo do histórico, duas críticas. Nove foram acionadas no primeiro desvio, duas críticas. Nesse primeiro passo, oito causas tinham sinal compatível no campo oficial, uma crítica. Foram 90 efeitos oficiais no primeiro desvio. Em 72, o estado anterior era igual e a v1 tinha o valor esperado no campo oficial. Nos outros 18, o valor de v1 no campo oficial diferia do esperado. Nenhum primeiro desvio frente à transição saudável ficou sem efeito oficial na apuração.

| Sistema | Episódios | Primeiros desvios | Representantes | Passos apresentados | Causas com sinal na fila | Confirmadas na revisão | Críticas confirmadas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 | 60 | 12 | 1 | 1 | 1 | 1 | 0 |
| T2 | 60 | 41 | 5 | 15 | 2 | 3 | 1 |
| T3 | 60 | 32 | 10 | 13 | 3 | 3 | 1 |
| T4 | 60 | 23 | 5 | 12 | 2 | 2 | 0 |
| Total | 240 | 108 | 21 | 41 | 8 | 9 | 2 |

## Comparação mecânica

A cota de 21 casos foi distribuída da mesma forma por sistema em cada fila comparada. A métrica soma causas distintas com sinal no campo oficial. Os controles e a fila integral foram apurados mecanicamente. Os revisores julgaram somente os representantes da candidata. [Formação das filas e critério do sinal](../baselines/triagem-entre-versoes.md).

| Fila | Casos | Causas com sinal, total ou média | Mediana | Mín.–máx. |
| --- | ---: | ---: | ---: | --- |
| Integral | 108 | 8 | — | — |
| Agrupamento por assinatura | 21 | 8 | — | — |
| Prefixos mais curtos | 21 | 3 | — | — |
| Sorteio sem reposição | 21 | 6,125 | 6 | 5–8 |
| Sorteio com uma ocorrência por operação primeiro | 21 | 8 | 8 | 8–8 |

A redução de 80,6% com preservação das oito causas atingiu a meta de viabilidade. A vantagem exigia um saldo de pelo menos +1 sobre o melhor controle de mesma cota. O saldo observado foi zero, inclusive por sistema contra o controle por operação.

## Confirmação cega e alcance complementar

Os quatro revisores classificaram 14 casos como defeitos e sete como diferenças legítimas. Todos entraram no custo da fila. Houve 14 alegações confirmadas, zero caso ou alegação inconclusiva e zero falso positivo. Entre as alegações confirmadas, seis apontaram para o campo oficial e cinco também tinham sinal compatível nesse campo. Uma causa recebe um único crédito ainda que mais de um caso a confirme. Todo representante com sinal teve alguma confirmação.

| Crédito na revisão | Causas | Críticas | Em comum com A | Acréscimo sobre A (18/24) | Em comum com ABC | Acréscimo sobre ABC (20/24) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| No campo do relato | 9 | 2 | 7 | +2 | 8 | +1 |
| No campo oficial | 5 | 1 | 4 | +1 | 5 | 0 |
| No campo oficial com sinal compatível | 4 | 0 | 3 | +1 | 4 | 0 |

O complemento cumpriu a condição de +2 sobre A e +1 sobre ABC sem falso positivo e sem acréscimos críticos. O critério aceita um campo alternativo quando a execução sustenta o observado, a versão saudável sustenta o esperado e uma única intervenção de causa restaura o esperado no próprio campo do relato. Por exemplo, se uma intervenção corrige um total e o texto do resumo, um relato sobre o resumo pode receber crédito mesmo que o juiz use o total como campo oficial. Ao exigir o ponteiro oficial no relato, a apuração reduz o complemento a +1 sobre A e zero sobre ABC. O resultado permanece igual ao acrescentar a exigência de sinal no mesmo ponteiro.

Mecanicamente, as oito causas com sinal da candidata e da fila integral acrescentavam duas sobre A e uma sobre ABC. Sob a regra de crédito no campo do relato, complementar A com a triagem leva a cobertura de 18/24 para 20/24 (+8,33 pontos percentuais). Complementar a união ABC passa de 20/24 para 21/24. Cada acréscimo é relativo à sua referência. Onze causas já confirmadas em A e 12 em ABC ficaram fora das confirmações da triagem.

## Auditoria posterior das mesmas decisões

Uma revisão semântica independente, sem acesso ao juiz, refez as 41 transições com o contrato vigente. As 20 transições anteriores aos passos finais foram consistentes com as regras. A revisão sustentou as 14 alegações de defeito e as sete diferenças legítimas. Oito alegações apontavam para campos alternativos e quatro causas receberam crédito exclusivamente nesses campos. Uma conferência mecânica externa refez a atribuição das 14 alegações às nove causas, com restauração inequívoca nos campos alternativos, e a sobreposição com os créditos do EXP-0030. Das nove causas, oito envolviam regras mantidas e uma envolvia regra alterada. A auditoria usou os mesmos 21 representantes, manteve as decisões lacradas e confirmou as métricas das três metas.

As duas causas adicionais sobre A violavam regras mantidas e ficaram sem ativação nas sessões de A. Uma foi relatada no campo oficial e a outra em campo alternativo. A causa adicional sobre ABC também violava uma regra mantida e chegou a ser acionada em ao menos uma sessão do EXP-0030 sem receber crédito. Seu relato aponta para campo alternativo. Nos dois acréscimos sobre A, a transição saudável também difere da executada no campo oficial do próprio passo.

## Custo adicional do estudo retrospectivo

| Etapa | Operações lógicas v1 e v2 | Restaurações lógicas v1 e v2 | Outras contagens |
| --- | --- | --- | --- |
| Preparação | 693 + 693 | 240 + 240 | Oito chamadas iniciais e 693 validações de passos em cada versão. |
| Revisão cega | — | — | 21 casos em quatro pacotes, 41 passos apresentados e 14 alegações. |
| Apuração | 693 + 693 | 240 + 240 | 102 verificações contrafactuais lógicas, além da reexecução. |
| Total dos dois replays | 2.772 | 960 | Passos adicionais ao EXP-0030 e fora da cota de 24 operações por sessão daquele campo. |

Na apuração, a sandbox registrou em v1 oito chamadas de estado inicial e 1.386 de passo. Em v2 foram oito chamadas de estado inicial, 1.386 de passo, 1.386 de transição saudável, 1.590 ao juiz e 204 de contrafactual. As chamadas verificadas incluem a repetição para aferir determinismo. Os 41 passos exibidos na revisão são prefixos já preparados.

A preparação registrou 1,068 s no processamento dos quatro sistemas, 5,51 ms na leitura e 9,14 ms na serialização e gravação. A apuração levou 3,267 s, incluindo 3,252 s de reexecução com apuração por produto. Esses são tempos locais de instrumentação. O intervalo entre disparar os quatro revisores GPT-6.2 Sol com esforço `high` em paralelo e receber os resultados foi de 83 s, incluindo coordenação. A autoria dos instrumentos também usou GPT-6.2 Sol, em contingência à indisponibilidade do Claude. Tokens, preço, tempo humano, acessos adicionais de triagem e custo integral de preparação e documentação ficaram sem medição.

Na auditoria mecânica de sobreposição dos 14 achados, a execução registrada levou 140,35 ms, com 30 passos de reexecução em v2 e 14 intervenções isoladas. Ao incluir quatro conferências preliminares completas, a auditoria mecânica somou 150 passos em v2 e 70 intervenções isoladas. Duas outras tentativas pararam antes da reexecução. A auditoria dispensou a repetição de v1 e manteve a revisão restrita aos mesmos representantes. A duração total da auditoria, o tempo da revisão semântica e o preço ficaram sem medição.

## Lacres e limites

| Lacre | SHA-256 |
| --- | --- |
| Instrumentos | `AE292B80EF86175C247F010ABA4DE715B71EB64C00380DF575C8029EC1CB9357` |
| Filas | `86A40BA9D07A3065C23526C2D7CE32825B70905408DE99B276AEB4B060E74520` |
| Decisões | `51D95C255FEF2CF5DA2F2995554A0CDF801183EA38247C430E66245111EC7539` |
| Resultado agregado | `2E6F492A4D0B822E84185076CFAA4837024798CF36098E855796278EE14EF604` |

A coordenação conferiu os lacres SHA-256 do EXP-0030 e refez a composição dos créditos por sessão das 24 entregas elegíveis antes e depois da apuração. A seleção foi recalculada e coincidiu com as filas lacradas. Os instrumentos tiveram sete testes de seleção, 15 de preparo e dez de apuração. Os julgamentos foram lacrados antes da consulta ao juiz. Nenhum episódio fora dos representantes foi aberto para obter crédito cego adicional.

O estudo conclui a sondagem retrospectiva sobre os mesmos quatro sistemas. As sementes variam a fila, e a confirmação se limita ao primeiro desvio escolhido. A redução de casos mede viabilidade nessa amostra. Uma assinatura agrupa pela forma do desvio. Mudanças legítimas e defeitos de causas distintas podem afetar o mesmo campo e cair no mesmo grupo, cujo crédito depende do representante escolhido. A vantagem em investigação aberta sob orçamento igual, o ganho de tempo humano, a economia de ponta a ponta, a precisão de outras filas e a transferência para outros sistemas ficaram sem medição. [Aprendizado de engenharia](../aprendizados/APR-0035.md).
