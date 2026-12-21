# Recombinação de trajetórias de uso

Em 24 operações por sistema, a recombinação com prioridade por cobertura acionou 6,063 causas distintas por semente, frente a 6,688 do sorteio de originais. As duas metas do [EXP-0031](../experiments/EXP-0031.md) ficaram abaixo do exigido. O resultado descreve uma sondagem retrospectiva nos mesmos quatro sistemas sintéticos do [EXP-0030](trajetorias-anteriores.md), sem novas sessões de investigação por IA.

## Referência literal e conjunto de episódios

A reexecução literal repetiu os 240 episódios e as 693 operações do EXP-0030. Os resultados históricos na versão anterior (v1) coincidiram com os gravados. A versão investigada (v2) teve 13 recusas. O juiz registrou 10 de 24 causas distintas, duas críticas, nos mesmos totais por sistema do estudo anterior. Das 14 causas fora do literal, seis exigiam operação nova e ficaram fora de todos os planos. As outras oito dão margem teórica para variação com operações conhecidas.

| Sistema | Operações literais | Causas literais | Críticas literais | Originais distintos | Variantes elegíveis | Variantes medidas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 | 173 | 1 | 0 | 58 | 649 | 517 |
| T2 | 185 | 3 | 1 | 39 | 133 | 132 |
| T3 | 160 | 3 | 1 | 60 | 927 | 690 |
| T4 | 175 | 3 | 0 | 60 | 310 | 292 |
| Total | 693 | 10 | 2 | 217 | 2.019 | 1.631 |

## Ativação por cota

A cota é por sistema. Cada semente agrega quatro sistemas, para até 96 operações na cota principal e 384 na sensibilidade. A média e a dispersão vêm dessas 32 somas por braço. A união conta cada causa uma vez por sistema entre as 32 sementes. A taxa por 100 operações usa o total efetivamente cobrado em cada semente e depois tira a média.

| Cota | Braço | Média | Mediana | Mín.–máx. | Desvio-padrão populacional | Críticas médias | Fora do literal, média | União de causas | Causas por 100 operações |
| ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 24 | A · Originais por sorteio | 6,688 | 7 | 3–9 | 1,424 | 1,750 | 0 | 10 | 7,092 |
| 24 | B · Ampliado por sorteio | 5,406 | 6 | 2–7 | 1,086 | 1,156 | 0,031 | 11 | 5,742 |
| 24 | C · Ampliado por cobertura | 6,063 | 6 | 4–8 | 1,029 | 1,625 | 0,125 | 10 | 6,319 |
| 24 | D · Originais por cobertura | 6,438 | 6 | 4–9 | 1,171 | 2,000 | 0 | 9 | 6,712 |
| 96 | A | 9,781 | 10 | 8–10 | 0,483 | 2,000 | 0 | 10 | 2,556 |
| 96 | B | 8,938 | 9 | 6–10 | 0,998 | 1,938 | 0,125 | 11 | 2,338 |
| 96 | C | 9,281 | 9 | 8–11 | 0,838 | 2,000 | 0,188 | 11 | 2,428 |
| 96 | D | 9,875 | 10 | 8–10 | 0,415 | 2,000 | 0 | 10 | 2,582 |

Cada braço alcançou duas críticas na união em ambas as cotas. B e C acionaram uma causa fora do literal na união de cada cota, em T4. Com 24 operações, C também perdeu uma causa literal de T2 na união frente a A. A seleção por cobertura favoreceu episódios mais curtos. Na cota de 24, 58,2% dos episódios de C tinham dois passos, frente a 43,5% de A. Os comprimentos selecionados foram de 2 a 6 passos, com máximo de 5 em C e D na cota principal. As variantes foram 911 de 1.050 episódios de B e 884 de 1.214 de C na cota principal, e 3.654 de 4.140 e 3.429 de 4.129 na sensibilidade.

## Ganhos, perdas e decisão

| Contraste em 24 | Ganhos médios | Perdas médias | Saldo médio | Mín.–máx. do saldo | Sementes com saldo positivo | Sistemas com saldo médio positivo | Saldo médio de críticas |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| C − A | 1,344 | 1,969 | −0,625 | −3 a +4 | 8/32 | 1 | −0,125 |
| C − B | 1,531 | 0,875 | +0,656 | −3 a +4 | 17/32 | 2 | +0,469 |
| C − D | 1,125 | 1,500 | −0,375 | −3 a +4 | 9/32 | 2 | −0,375 |
| D − A | 0,688 | 0,938 | −0,250 | −3 a +3 | 7/32 | 1 | +0,250 |
| B − A | 1,313 | 2,594 | −1,281 | −5 a +3 | 4/32 | 1 | −0,594 |

C precisava de +2 causas, em média, frente a A e B, com saldo médio positivo em pelo menos dois sistemas contra cada um, e de vantagem média frente a D. O saldo médio de C foi positivo em T4 frente a A, em T2 e T3 frente a B e em T1 e T4 frente a D. O ganho médio de C fora do literal frente a A foi +0,125, aquém de +1. D ficou abaixo de +2 causas em média e só teve saldo positivo em T3, frente à exigência de dois sistemas.

A média de críticas de C caiu frente a A e D. Em T3, C perdeu uma crítica em 10 sementes frente a A, quatro frente a B e 12 frente a D. Uma semente de C frente a B teve troca de críticas entre sistemas. B frente a A perdeu críticas em 12 sementes em T2 e 11 em T3, com duas sementes com troca entre sistemas. D preservou as críticas frente a A.

Com 96 operações, os saldos médios de C frente a A, B e D foram −0,500, +0,344 e −0,594. D ficou +0,094 frente a A e B ficou −0,844. B perdeu uma crítica frente a A em duas sementes de T3. A sensibilidade preservou a direção dos contrastes de C, com maior volume de operações.

## Exposição do sinal entre versões

O sinal compatível exige que o primeiro desvio amplo entre v1 e v2 ocorra com estados anteriores iguais. As duas versões precisam divergir no campo exato reconhecido pelo juiz e v1 precisa apresentar nele o valor esperado da intervenção. Todos os primeiros desvios tiveram estados anteriores iguais. Os totais abaixo são ocorrências nos planos. Uma sequência reutilizada pode aparecer em mais de um plano.

| Cota | Braço | Primeiros desvios | Com sinal compatível | Sem sinal compatível | Taxa compatível | Causas distintas com sinal na união |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 24 | A | 449 | 285 | 164 | 63,5% | 8 |
| 24 | B | 445 | 290 | 155 | 65,2% | 9 |
| 24 | C | 380 | 225 | 155 | 59,2% | 9 |
| 24 | D | 436 | 263 | 173 | 60,3% | 7 |
| 96 | A | 1.745 | 1.172 | 573 | 67,2% | 8 |
| 96 | B | 1.807 | 1.240 | 567 | 68,6% | 10 |
| 96 | C | 1.692 | 1.155 | 537 | 68,3% | 10 |
| 96 | D | 1.748 | 1.195 | 553 | 68,4% | 8 |

No literal, 72 de 108 primeiros desvios tiveram sinal compatível, abrangendo oito das dez causas ativadas. Em C com 24 operações, 44 dos 155 desvios sem correspondência ocorreram no mesmo passo de uma ativação reconhecida pelo juiz. Nos outros 111, o primeiro passo divergente ficou sem ativação reconhecida. Diferenças podem refletir mudanças legítimas de regra ou preceder o efeito de uma causa.

Entre as dez causas ativadas por C na união de 24 operações, oito coincidiram com confirmações do A do EXP-0030 e nove com a união ABC anterior. Entre as nove com sinal compatível, as sobreposições foram sete e oito. Em ambos os recortes, duas causas estavam ausentes das confirmações de A e uma da união ABC. Entre as 20 causas confirmadas pela união ABC anterior, 11 ficaram fora das ativações de C e 12 fora dos seus sinais compatíveis. Com 96 operações, C teve 11 ativações distintas e 10 causas com sinal na união, com sobreposição respectiva de dez e nove com a união ABC. A apuração de campo e a sondagem têm orçamentos diferentes. A exposição do sinal descreve a saída do instrumento. Sua leitura por investigadores e sua contribuição a confirmações ficaram sem medição.

## Operações, recusas e custo de medição

| Cota | Braço | Operações lógicas por versão | Cota ociosa | Recusas em v2 | Recusas em v1 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 24 | A | 3.018 | 54 | 47 | 0 |
| 24 | B | 3.012 | 60 | 277 | 231 |
| 24 | C | 3.070 | 2 | 290 | 266 |
| 24 | D | 3.069 | 3 | 29 | 0 |
| 96 | A | 12.245 | 43 | 230 | 0 |
| 96 | B | 12.235 | 53 | 1.156 | 952 |
| 96 | C | 12.233 | 55 | 1.180 | 958 |
| 96 | D | 12.239 | 49 | 248 | 0 |

Os 1.024 planos, somados ao literal, cobraram 61.814 operações e 21.263 restaurações lógicas por versão. Cada sequência distinta foi executada uma vez por sistema. Das 21.263 consultas ao cache, 19.415 foram acertos. A medição fez 1.848 restaurações efetivas e 5.210 operações efetivas em cada versão. As chamadas verificadas na sandbox totalizaram 10.428 em v1 e 33.684 em v2, contando a verificação de determinismo. Em v2 foram oito chamadas de estado inicial, 10.420 de passo, 10.420 de transição saudável, 11.628 ao juiz e 1.208 de intervenção.

A geração, seleção e lacre tomaram 3,24 s em conjunto. O tempo exclusivo de seleção ficou sem medição no lacre. A medição tomou 21,34 s, incluindo 0,39 s para validar os planos, 20,84 s para abrir referências e reexecutar e 0,09 s para ler os créditos anteriores. Aproximadamente 16,40 s foram de execução com juiz em v2, 4,03 s de referência v1 e 0,09 s de restaurações, dentro da reexecução. O total de geração e medição foi 24,58 s. Esses tempos locais dependem do cache e da instrumentação.

As recusas consumiram cota e foram mais comuns nos braços com recombinação, inclusive na referência v1. O instrumento registrou zero divergência local sem crédito na verificação do juiz. A sondagem deixou a precisão de relatos sem medição, pois o desenho só previu a reexecução de episódios. Os custos em tokens e USD da preparação e da documentação ficaram sem medição. Como referência separada, o campo do EXP-0030 consumiu 1.918.734 tokens e 192 operações em A e 5.946.128 tokens e 576 operações em ABC. O custo em USD daquele campo ficou sem medição.

## Lacres e limites

| Lacre | SHA-256 |
| --- | --- |
| Instrumentos originais | `2CDFB555372653C6ACE8A81C365F8B4E152BB26EE3BBD81B239CBF54417FD53D` |
| Planos | `AF0ADAC09272EC091095BF038A983C26FEB1D2FC29CA3F61D4953891740B5358` |
| Instrumento de medição ajustado | `6A3A59087277CF818DAE8D14FCB4DCEDF202D28D2984B964C5E8FAEA96A85DBE` |
| Resultado agregado | `94048C9A4130C9A0486AC76FFD3A5A73AAFE9ED319E3EAC12B700C6096F69663` |

A primeira tentativa de medição parou antes de abrir os casos porque o índice de hashes usava o CSV do PowerShell com colunas `Algorithm,Hash,Path`. A cópia ajustada mudou somente o leitor `csvIndex` para aceitar esse formato com validação SHA-256. A segunda tentativa usou os mesmos planos e critérios, com a validação do gerador, do selador e da medição ajustada em 9, 16 e 10 testes sintéticos, respectivamente.

As 32 sementes variam a seleção sobre os mesmos sistemas. A variação observada fica restrita à troca da ação final, às variantes selecionadas e às definições de novidade estrutural deste desenho. O ganho em confirmação de defeitos, a transferência para outros sistemas e o custo de usar o sinal em campo ficaram sem medição. A [APR-0034](../aprendizados/APR-0034.md) registra a lição de engenharia.
