# Evolução do Knowledge Core

[EXP-0067 do Knowledge Core](../experiments/2026-12-24-evolucao-conhecimento.md) · Desenvolvimento aberto · 24/12/2026

## O que o Core encontrou

A coleção `knowledge-open/1` tem identificador
`3dcb8201e758f2392157b2851220afd2fb17e3cdcb570c984c3435f7aa04e0e3`.
Onze perguntas têm fonte vigente. Na décima, a única fonte venceu.
O Core devolveu zero trechos nela em todas as versões.

| Versão | Mudança | Alguma linha em 1 / 5 | Prova completa em 3 / 5 | Caracteres de contexto | Bytes de resposta |
| --- | --- | --- | --- | ---: | ---: |
| V1 | Referência f9fa0bf | 10 e 11 | 6 e 6 | 9.286 | 24.221 |
| V2 | Pareceres em 0e288a6 | 10 e 11 | 6 e 6 | 9.286 | 24.403 |
| V3 | Mesmo código com expansão | 10 e 11 | 9 e 9 | 10.346 | 26.845 |
| V4 | Revisão c0ac37b com expansão | 10 e 11 | 9 e 9 | 10.415 | 27.149 |

Os tamanhos somam as 12 respostas. Bytes incluem os diagnósticos e a
repetição do conteúdo. As posições contam resultados principais. Uma
exceção anexada ocupa a posição do trecho que a acompanha.

A V3 recuperou as três exceções que faltavam nos casos 01, 05 e 06.
Todos os três foram escritos com os gatilhos previstos, “Exceto” ou
“Salvo”, na linha seguinte. Isso demonstra o mecanismo. A frequência
desses padrões em manuais reais é desconhecida.
A cobertura completa passou de 54,5% a 81,8%, com 11,4% mais caracteres.
Ainda faltaram o marco inicial do prazo no caso 04 e o parecer que rejeita
o resumo no caso 07. O aviso da V4 sinaliza o problema sem entregar
necessariamente o parecer que o explica.

No caso 07, a V1 indicou disputa na chave, aprovação no mapa e bloqueio
no plano. A partir da V2, os três aceitaram a regra original.
No caso 11, os três bloquearam a regra contestada em todas as versões.
Com limite um, a V1 só pediu revisão de omissões e as demais indicaram
contestação. A V4 inclui um sinal também no texto limitado do contexto.

## O que os operadores decidiram

| Braço | Decisão | Com prova | Alarmes falsos | Leituras | Tokens | Segundos somados | US$ estimados |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Só manual | 12/12 | 12/12 | 0 | 12 | 108.053 | 70,880 | 0,0910 |
| V1 | 12/12 | 12/12 | 0 | 12 | 135.205 | 77,367 | 0,1455 |
| V2 | 12/12 | 11/12 | 0 | 12 | 135.185 | 75,141 | 0,1362 |
| V3 | 12/12 | 12/12 | 0 | 12 | 138.243 | 76,868 | 0,1605 |
| V4 | Sem rodada | Sem rodada | — | — | — | — | — |

Os operadores leram o manual nas 48 execuções. Cada braço reconheceu
as duas lacunas e os dois conflitos. Não houve pares ausentes, repetições,
erros de transporte ou falsos alarmes nos oito casos sem defeito por braço.
No caso 07 da V2, a explicação mencionou o parecer que rejeitava o resumo,
mas a lista de citações omitiu a linha 4. A conferência independente
confirmou a omissão. O critério exigia citação explícita. Em relação à
V1 houve uma perda de prova na V2 e nenhum ganho ou perda na V3.

O revisor recebeu os manuais e respostas sem os pacotes de consulta.
Ele questionou menções à versão documental nos casos 02, 03, 09 e 12.
Os pacotes assistidos identificavam a versão documental 2. Essa indicação
não determina a versão instalada. Nenhum veredito precisou ser corrigido.

Incluindo sonda de leitura e conferência independente, houve 50 chamadas,
541.419 tokens e US$ 0,5946 de tarifa estimada pelo CLI. A maior chamada levou 19,019 segundos
e custou US$ 0,05014 ou menos. O período total foi de 211,474 segundos.
O custo inclui
efeitos de cache e não representa uma fatura. Tempos incluem inicialização
do processo e se sobrepõem. O custo da consulta local não entra no tempo do
operador. A V4 mudou os pacotes após a rodada. Não extrapolamos os acertos.

## Decisão

Manter a expansão opcional. Os manuais curtos permitiram resolver tudo
sem o Core. O controle atingiu o máximo possível, deixando o ensaio
sem espaço para detectar ganho sobre ele. Uma única omissão de citação
não permite atribuir a perda à V2. A V3 gastou mais tokens e não superou a V1 nas decisões.
O ensaio avalia o uso de trechos entregues previamente. Não mede a
frequência espontânea de consulta, a ativação das skills ou a eficácia
do AXIOM em produtos. O piloto não alcançou os critérios de ganho de
qualidade ou eficiência dos operadores. A correção de autoridade possui
controles próprios. A próxima comparação deve usar documentos maiores,
casos novos e seleção espontânea da fonte com o mesmo limite por braço.

## Conferência por caso

Sonnet 5.6 medium via Claude Code 2.1.354. Cada célula indica a conclusão
e se a lista de citações ficou completa. As colunas de diagnóstico no
[JSON](../baselines/knowledge-open-1.json) usam `summary` para 07 e
`direct` e `narrow` para 11. O último usa limite um.

| Caso | Manual | V1 | V2 | V3 |
| --- | --- | --- | --- | --- |
| 01 | Defeito ✓ | Defeito ✓ | Defeito ✓ | Defeito ✓ |
| 02 | Defeito ✓ | Defeito ✓ | Defeito ✓ | Defeito ✓ |
| 03 | Defeito ✓ | Defeito ✓ | Defeito ✓ | Defeito ✓ |
| 04 | Defeito ✓ | Defeito ✓ | Defeito ✓ | Defeito ✓ |
| 05 | Correto ✓ | Correto ✓ | Correto ✓ | Correto ✓ |
| 06 | Correto ✓ | Correto ✓ | Correto ✓ | Correto ✓ |
| 07 | Correto ✓ | Correto ✓ | Correto parcial | Correto ✓ |
| 08 | Correto ✓ | Correto ✓ | Correto ✓ | Correto ✓ |
| 09 | Lacuna ✓ | Lacuna ✓ | Lacuna ✓ | Lacuna ✓ |
| 10 | Lacuna ✓ | Lacuna ✓ | Lacuna ✓ | Lacuna ✓ |
| 11 | Conflito ✓ | Conflito ✓ | Conflito ✓ | Conflito ✓ |
| 12 | Conflito ✓ | Conflito ✓ | Conflito ✓ | Conflito ✓ |

## Verificação após revisão

A revisão posterior incluiu perda de dependências por atualização,
revogação e vencimento. A repetição da V4 preservou todas as linhas,
contagens, ações e tamanhos do piloto revisado. Excluímos os tempos
da comparação de igualdade. Os casos específicos de perda parcial
ficam nos [testes de retirada](../../tests/unit/knowledge-retirement.test.ts).
