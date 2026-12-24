# Knowledge Core · V5 a V10 em perguntas novas

**Manter o piloto opcional.** A busca passou de 53 para 57 provas completas
em 90 perguntas respondíveis. Faltam 24 para alcançar 81 de 90. A V10
reduziu tokens em 9,2% diante da V9, abaixo dos 20% previstos. Nenhum
operador deixou de abrir o manual.

[Protocolo EXP-0068](../experiments/EXP-0068.md) ·
[Dados agregados](#dados-agregados) ·
[Rodada anterior](evolucao-conhecimento.md)

## Busca isolada

Uma pergunta só pontua em “completa” quando todas as linhas mínimas estão
entre os cinco resultados, incluindo continuações. Cada perfil usa até
6.000 caracteres no contexto. O JSON integral inclui diagnóstico e pode
ser maior. São 12 casos abertos com um vencido e 100 novos com dez lacunas.
As colunas de bytes, algum acerto e variação se referem à bateria nova.

| Perfil acumulado | Abertas completas | Alguma linha | Novas completas | Ganhos / perdas | Bytes totais |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sem opções | 6/11 | 74/90 | 53/90 | — | 224.968 |
| V5 · continuação | 9/11 | 74/90 | 53/90 | 0 / 0 | 226.668 |
| V6 · definição | 10/11 | 74/90 | 54/90 | 1 / 0 | 231.016 |
| V7 · parecer | 11/11 | 74/90 | 54/90 | 0 / 0 | 231.016 |
| V8 · termos locais | 11/11 | 78/90 | 57/90 | 3 / 0 | 258.166 |
| V9 · sessão medida | 11/11 | 78/90 | 57/90 | 0 / 0 | 258.166 |
| V10 · resposta compacta | 11/11 | 78/90 | 57/90 | 0 / 0 | 152.070 |

São configurações de uma candidata congelada. A V5 introduz a bateria
externa. Na comparação direta com o código de busca de `9a553cc`, houve
igualdade byte a byte nas 100 respostas sem opções e nas 100 com
continuação. Essa equivalência só vale nesta coleção. A busca atual também
bloqueia termos refutados antes aceitos sem opção. Depois das correções da
revisão em `c43c2b0`, a conferência dos resultados dos dois lotes,
desconsiderando tempos, e dos pacotes dos operadores não encontrou mudança.

## Onde falta prova

| Tipo | V5 completa | V10 completa | V10 com ao menos uma linha |
| --- | ---: | ---: | ---: |
| Regra simples | 10/10 | 10/10 | 10/10 |
| Exceção | 5/15 | 6/15 | 14/15 |
| Duas fontes | 6/15 | 7/15 | 12/15 |
| Definição | 6/15 | 7/15 | 13/15 |
| Versão | 8/10 | 8/10 | 8/10 |
| Conflito ou parecer | 9/10 | 9/10 | 10/10 |
| Sinônimo | 6/10 | 6/10 | 6/10 |
| Isolamento | 3/5 | 4/5 | 5/5 |

Em 21 das 33 falhas veio parte da prova. Em 12 faltou toda a prova
necessária. Mesmo resolvendo todas as parciais, chegaríamos a 78/90.
A próxima experiência deve testar vínculos entre regra e exceção, anexo
e definição, além de recuperar perguntas sem qualquer linha útil. Para
atingir 90% seria preciso recuperar também ao menos três destas últimas.

A V8 ganhou em exceção, duas fontes e isolamento. Nos dez testes de
sinônimos não houve avanço. Os seis com glossário já eram completos.
O isolamento teve uma resposta incompleta, sem evidência de outra
organização. Nenhum trecho vencido apareceu. Cinco casos sinalizaram
conflito e cinco emitiram alerta. A V10 trouxe 115 linhas fora do conjunto
mínimo diante de 91 na V5. Podem incluir material útil. Em cada uma das
dez lacunas vieram trechos, e nove sugeriram verificar efeitos observáveis.
Há risco de confundir assunto parecido com regra aplicável. Uma busca com
resultados não garante que exista resposta.

Por autor, a V5 obteve 15/25, 10/25, 19/25 e 9/15. A V10 obteve 16/25,
12/25, 19/25 e 10/15. Os temas variam por autor. Não há repetição
suficiente para atribuir causalidade ou estimar eficácia em produção.
O tempo mediano local de consulta e serialização foi de 3,91 ms na V5 e
4,27 ms na V10, com ordem rotativa e possíveis interferências da máquina.

## Operadores e observação

| Condição | Decisões com prova | Leituras do manual | Tokens totais |
| --- | ---: | ---: | ---: |
| Só manual | 8/8 | 8 | 72.582 |
| V5 | 8/8 | 8 | 90.194 |
| V6 | 8/8 | 8 | 90.660 |
| V7 | 8/8 | 8 | 90.452 |
| V8 | 8/8 | 8 | 92.343 |
| V9 | 8/8 | 8 | 92.366 |
| V10 | 8/8 | 8 | 83.844 |

Os agentes abriram o manual nas 56 execuções. A revisão separada, sem
rótulos dos perfis ou gabarito, concordou com as 56 decisões e provas.
Nenhum falso alarme. Na lacuna citaram uma regra de outro item para explicar
por que ela não resolvia o caso. A avaliação admite contexto extra. Nos
sinônimos o agente também teve acesso ao glossário. Uma consulta havia sido
fornecida previamente em cada braço V5 a V10. Há apenas oito perguntas
distintas e manuais curtos. O controle já alcançou a pontuação máxima.
Não foi demonstrada melhora na decisão final.

Tokens incluem entrada, saída, leitura e gravação de cache informados
pela CLI. No lote de 100 consultas a V10 retirou 41,1% dos bytes diante
da V9. Nos oito casos de agentes a economia foi de 8.522 tokens e ainda
se gastaram 11.262 a mais que no controle. O custo listado depende de
cache e ordem. O JSON traz estimativas em dólares e soma de tempos por
condição, sem os controles de infraestrutura e de revisão.

A sessão observou 100/100 consultas tanto em V9 como em V10. A busca
subjacente foi idêntica à de V8. A entrada por produto foi verificada
separadamente com testes de integração sintéticos. A frequência espontânea
de consulta pelos agentes do AXIOM permanece desconhecida. Não houve
missão de produto, gravação de histórico de uso nem acesso à reserva cega.
Uma nova rodada de eficácia precisa de outra coleção independente.

## Dados agregados

Os vetores seguem a ordem de `columns`. Tempos em milissegundos por consulta, custo estimado dos agentes em dólares.

```json
{
  "protocol": "knowledge-comparison/1",
  "openDigest": "3dcb8201e758f2392157b2851220afd2fb17e3cdcb570c984c3435f7aa04e0e3",
  "externalDigest": "6c34f60fd470a9f5ca11b1daf5bf3424a78138622c2cf49bf1d8ade6e5b238b5",
  "columns": [
    "profile",
    "cases",
    "eligible",
    "hit5",
    "complete5",
    "gained",
    "lost",
    "empty",
    "casesWithAlerts",
    "casesWithConflicts",
    "observed",
    "lines",
    "outside",
    "bytes",
    "p50ms",
    "p95ms"
  ],
  "open": [
    ["default",12,11,11,6,0,0,1,2,1,0,18,2,24707,4.091,14.609],
    ["V5",12,11,11,9,3,0,1,2,1,0,21,2,27149,4.15,5.967],
    ["V6",12,11,11,10,1,0,1,2,1,0,22,2,28555,3.986,26.972],
    ["V7",12,11,11,11,1,0,1,2,1,0,23,2,30332,4.296,8.082],
    ["V8",12,11,11,11,0,0,1,2,1,0,23,2,30332,4.564,7.879],
    ["V9",12,11,11,11,0,0,1,2,1,12,23,2,30332,4.833,8.67],
    ["V10",12,11,11,11,0,0,1,2,1,12,23,2,17593,4.728,6.042]
  ],
  "external": [
    ["default",100,90,74,53,0,0,12,4,5,0,196,91,224968,3.981,5.762],
    ["V5",100,90,74,53,0,0,12,4,5,0,196,91,226668,3.905,6.214],
    ["V6",100,90,74,54,1,0,12,4,5,0,197,91,231016,4.091,6.014],
    ["V7",100,90,74,54,0,0,12,4,5,0,197,91,231016,4.099,6.467],
    ["V8",100,90,78,57,3,0,7,5,5,0,228,115,258166,4.216,6.792],
    ["V9",100,90,78,57,0,0,7,5,5,100,228,115,258166,4.221,6.394],
    ["V10",100,90,78,57,0,0,7,5,5,100,228,115,152070,4.272,6.553]
  ],
  "author": {
    "A": [
      ["default",25,25,23,15,0,0,2,0,0,0,35,7,40146,4.663,6.475],
      ["V5",25,25,23,15,0,0,2,0,0,0,35,7,40571,4.288,6.508],
      ["V6",25,25,23,15,0,0,2,0,0,0,35,7,41396,4.355,7.222],
      ["V7",25,25,23,15,0,0,2,0,0,0,35,7,41396,4.858,6.957],
      ["V8",25,25,24,16,1,0,1,0,0,0,40,10,45615,4.94,6.956],
      ["V9",25,25,24,16,0,0,1,0,0,25,40,10,45615,5.064,6.904],
      ["V10",25,25,24,16,0,0,1,0,0,25,40,10,28240,4.776,7.353]
    ],
    "B": [
      ["default",25,25,20,10,0,0,2,0,0,0,63,33,64553,3.895,5.326],
      ["V5",25,25,20,10,0,0,2,0,0,0,63,33,64978,4.041,6.523],
      ["V6",25,25,20,11,1,0,2,0,0,0,64,33,66851,4.854,5.957],
      ["V7",25,25,20,11,0,0,2,0,0,0,64,33,66851,4.545,6.475],
      ["V8",25,25,21,12,1,0,1,0,0,0,74,41,74772,4.099,5.813],
      ["V9",25,25,21,12,0,0,1,0,0,25,74,41,74772,4.267,5.778],
      ["V10",25,25,21,12,0,0,1,0,0,25,74,41,43825,4.459,6.339]
    ],
    "C": [
      ["default",25,25,21,19,0,0,3,4,5,0,48,12,60089,3.769,5.232],
      ["V5",25,25,21,19,0,0,3,4,5,0,48,12,60514,3.502,4.843],
      ["V6",25,25,21,19,0,0,3,4,5,0,48,12,61339,3.864,5.664],
      ["V7",25,25,21,19,0,0,3,4,5,0,48,12,61339,3.658,5.631],
      ["V8",25,25,22,19,0,0,1,5,5,0,53,15,66495,3.996,6.386],
      ["V9",25,25,22,19,0,0,1,5,5,25,53,15,66495,3.797,5.71],
      ["V10",25,25,22,19,0,0,1,5,5,25,53,15,38389,3.773,5.949]
    ],
    "D": [
      ["default",25,15,10,9,0,0,5,0,0,0,50,39,60180,3.783,5.399],
      ["V5",25,15,10,9,0,0,5,0,0,0,50,39,60605,4.192,5.763],
      ["V6",25,15,10,9,0,0,5,0,0,0,50,39,61430,3.917,5.834],
      ["V7",25,15,10,9,0,0,5,0,0,0,50,39,61430,3.585,5.545],
      ["V8",25,15,11,10,1,0,4,0,0,0,61,49,71284,4.121,5.659],
      ["V9",25,15,11,10,0,0,4,0,0,25,61,49,71284,4.121,5.631],
      ["V10",25,15,11,10,0,0,4,0,0,25,61,49,41616,4.265,5.925]
    ]
  },
  "categories": {
    "simple": [
      ["default",10,10,10,10,0,0,0,0,0,0,12,2,14608,4,6.886],
      ["V5",10,10,10,10,0,0,0,0,0,0,12,2,14778,4.033,6.827],
      ["V6",10,10,10,10,0,0,0,0,0,0,12,2,15108,4.355,14.737],
      ["V7",10,10,10,10,0,0,0,0,0,0,12,2,15108,4.681,7.562],
      ["V8",10,10,10,10,0,0,0,0,0,0,13,3,15894,5.349,6.973],
      ["V9",10,10,10,10,0,0,0,0,0,10,13,3,15894,5.578,8.135],
      ["V10",10,10,10,10,0,0,0,0,0,10,13,3,10009,5.354,7.507]
    ],
    "exception": [
      ["default",15,15,13,5,0,0,2,0,0,0,23,5,25538,4.663,6.475],
      ["V5",15,15,13,5,0,0,2,0,0,0,23,5,25793,4.542,6.508],
      ["V6",15,15,13,5,0,0,2,0,0,0,23,5,26288,4.207,7.222],
      ["V7",15,15,13,5,0,0,2,0,0,0,23,5,26288,5.111,6.601],
      ["V8",15,15,14,6,1,0,1,0,0,0,27,7,29721,4.567,6.418],
      ["V9",15,15,14,6,0,0,1,0,0,15,27,7,29721,4.646,6.394],
      ["V10",15,15,14,6,0,0,1,0,0,15,27,7,18231,4.505,7.353]
    ],
    "distributed": [
      ["default",15,15,12,6,0,0,2,0,0,0,42,24,42154,4.7,5.326],
      ["V5",15,15,12,6,0,0,2,0,0,0,42,24,42409,4.519,6.88],
      ["V6",15,15,12,6,0,0,2,0,0,0,42,24,42904,5.291,6.014],
      ["V7",15,15,12,6,0,0,2,0,0,0,42,24,42904,4.955,6.702],
      ["V8",15,15,12,7,1,0,1,0,0,0,50,31,49412,4.581,7.508],
      ["V9",15,15,12,7,0,0,1,0,0,15,50,31,49412,4.615,5.879],
      ["V10",15,15,12,7,0,0,1,0,0,15,50,31,28758,4.813,7.168]
    ],
    "definition": [
      ["default",15,15,12,6,0,0,0,0,0,0,30,12,32003,3.573,6.018],
      ["V5",15,15,12,6,0,0,0,0,0,0,30,12,32258,3.503,5.623],
      ["V6",15,15,12,7,1,0,0,0,0,0,31,12,33801,4.048,5.865],
      ["V7",15,15,12,7,0,0,0,0,0,0,31,12,33801,4.474,5.218],
      ["V8",15,15,13,7,0,0,0,0,0,0,33,13,35266,3.869,5.813],
      ["V9",15,15,13,7,0,0,0,0,0,15,33,13,35266,4.052,5.474],
      ["V10",15,15,13,7,0,0,0,0,0,15,33,13,21125,3.734,6.924]
    ],
    "version": [
      ["default",10,10,8,8,0,0,2,0,0,0,12,4,14631,3.733,5.259],
      ["V5",10,10,8,8,0,0,2,0,0,0,12,4,14801,3.502,4.843],
      ["V6",10,10,8,8,0,0,2,0,0,0,12,4,15131,3.776,5.664],
      ["V7",10,10,8,8,0,0,2,0,0,0,12,4,15131,3.655,5.631],
      ["V8",10,10,8,8,0,0,1,0,0,0,14,6,16853,3.754,6.386],
      ["V9",10,10,8,8,0,0,1,0,0,10,14,6,16853,3.72,5.565],
      ["V10",10,10,8,8,0,0,1,0,0,10,14,6,10774,3.741,5.949]
    ],
    "conflict": [
      ["default",10,10,9,9,0,0,1,4,5,0,27,5,35854,3.576,4.796],
      ["V5",10,10,9,9,0,0,1,4,5,0,27,5,36024,3.428,5.22],
      ["V6",10,10,9,9,0,0,1,4,5,0,27,5,36354,3.504,6.91],
      ["V7",10,10,9,9,0,0,1,4,5,0,27,5,36354,3.639,6.141],
      ["V8",10,10,10,9,0,0,0,5,5,0,30,6,39736,3.996,7.141],
      ["V9",10,10,10,9,0,0,0,5,5,10,30,6,39736,3.815,6.222],
      ["V10",10,10,10,9,0,0,0,5,5,10,30,6,21557,3.882,5.631]
    ],
    "synonym": [
      ["default",10,10,6,6,0,0,4,0,0,0,12,5,21558,3.677,4.931],
      ["V5",10,10,6,6,0,0,4,0,0,0,12,5,21728,3.636,5.145],
      ["V6",10,10,6,6,0,0,4,0,0,0,12,5,22058,3.874,5.851],
      ["V7",10,10,6,6,0,0,4,0,0,0,12,5,22058,3.532,5.259],
      ["V8",10,10,6,6,0,0,4,0,0,0,13,6,23537,4.155,6.903],
      ["V9",10,10,6,6,0,0,4,0,0,10,13,6,23537,3.838,5.821],
      ["V10",10,10,6,6,0,0,4,0,0,10,13,6,13804,4.129,6.083]
    ],
    "missing": [
      ["default",10,0,0,0,0,0,0,0,0,0,31,31,30553,3.881,5.762],
      ["V5",10,0,0,0,0,0,0,0,0,0,31,31,30723,4.192,5.763],
      ["V6",10,0,0,0,0,0,0,0,0,0,31,31,31053,4.201,5.628],
      ["V7",10,0,0,0,0,0,0,0,0,0,31,31,31053,3.585,5.973],
      ["V8",10,0,0,0,0,0,0,0,0,0,37,37,35935,3.89,5.226],
      ["V9",10,0,0,0,0,0,0,0,0,10,37,37,35935,4.169,5.631],
      ["V10",10,0,0,0,0,0,0,0,0,10,37,37,20741,4.265,5.925]
    ],
    "isolation": [
      ["default",5,5,4,3,0,0,1,0,0,0,7,3,8069,4.049,5.399],
      ["V5",5,5,4,3,0,0,1,0,0,0,7,3,8154,4.856,5.821],
      ["V6",5,5,4,3,0,0,1,0,0,0,7,3,8319,3.917,5.723],
      ["V7",5,5,4,3,0,0,1,0,0,0,7,3,8319,3.433,5.545],
      ["V8",5,5,5,4,1,0,0,0,0,0,11,6,11812,3.651,5.189],
      ["V9",5,5,5,4,0,0,0,0,0,5,11,6,11812,3.495,4.935],
      ["V10",5,5,5,4,0,0,0,0,0,5,11,6,7071,3.927,5.13]
    ]
  },
  "agents": [
    {
      "arm": "A",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 72582,
      "ms": 50085,
      "cost": 0.065448
    },
    {
      "arm": "V5",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 90194,
      "ms": 50816,
      "cost": 0.100209
    },
    {
      "arm": "V6",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 90660,
      "ms": 49475,
      "cost": 0.085682
    },
    {
      "arm": "V7",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 90452,
      "ms": 50752,
      "cost": 0.062291
    },
    {
      "arm": "V8",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 92343,
      "ms": 51576,
      "cost": 0.069236
    },
    {
      "arm": "V9",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 92366,
      "ms": 50317,
      "cost": 0.065996
    },
    {
      "arm": "V10",
      "n": 8,
      "decisions": 8,
      "proofs": 8,
      "alarms": 0,
      "reads": 8,
      "hits": 8,
      "tokens": 83844,
      "ms": 49610,
      "cost": 0.087947
    }
  ]
}
```
