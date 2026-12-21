# Continuidade, escolha e leitura de caminhos

A consulta local permite separar pistas atuais de chaves que exigem nova investigação. Os pilotos ainda não demonstram vantagem de descoberta sobre um pedido profissional com notas e filtros. A decisão de engenharia é oferecer somente a [consulta após o plano](../../docs/continuidade-investigacao.md), sem ativação automática.

## Recorte da memória

No [EXP-0033](../experiments/EXP-0033.md) houve 16 de 16 planos corretos. Em 64 pares de componente e chave, 16 tinham uma referência vigente, 20 exigiam nova conferência e 28 não tinham pista utilizável. O filtro por componente reteve 192 de 288 notas acumuladas. A projeção devolveu 36 vínculos. A primeira saída reduziu os bytes totais em 83,6% frente a todas as notas e em 75,4% frente ao filtro por componente. O pior plano reduziu 76,7% frente a todas as notas. O filtro exato com notas já classificadas foi menor que o JSON em 1.177 bytes.

O [EXP-0035](../experiments/EXP-0035.md) acrescentou um resumo em linhas. A revisão também reforçou o aviso sobre data e omissões, identificou o tipo da fonte e bloqueou componente não autorizado e conflito ativo sem chave. Por isso a saída JSON atual é maior que a primeira. O formato curto reutiliza a mesma decisão e registra uma fonte por referência.

| Bateria | Notas completas | Filtro exato | Primeiro JSON | JSON atual | Texto breve |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desenvolvimento, 16 planos | 46.448 | 6.450 | 7.627 | 8.411 | 4.374 |
| Nova, 16 planos | 48.328 | 6.746 | 7.853 | 8.637 | 4.495 |

Na nova bateria, o resumo ficou 42,8% abaixo do primeiro formato e 33,4% abaixo do filtro exato em bytes UTF-8. A menor redução por plano frente ao primeiro formato foi 38,0%. A distribuição das 64 decisões se repetiu por desenho e as 64 estavam corretas. O primeiro formato na nova bateria foi reconstituído retirando o tipo da fonte e restaurando o aviso anterior. A métrica de bytes não mede tokens, esforço de rotular ou qualidade de descoberta.

## Escolha com pistas disponíveis

No [EXP-0034](../experiments/EXP-0034.md) e na repetição do EXP-0035, cada grupo fez quatro escolhas de quatro caminhos e quatro diagnósticos. Cada conjunto incluiu 12 causas previstas, quatro críticas e sete em caminhos sem nota. As mesmas quatro missões se repetiram. Não some as duas rodadas como causas novas. A e A2 são repetições independentes do mesmo pedido. B tem o filtro exato. C recebeu primeiro JSON e depois o formato curto.

| Rodada | Grupo | Causas | Críticas | Sem nota | Tokens | USD estimado | Soma de segundos |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 34 | A | 12 | 4 | 7 | 37.572 | 0,065858 | 20,187 |
| 34 | A2 | 11 | 4 | 6 | 37.846 | 0,058981 | 22,478 |
| 34 | B | 12 | 4 | 7 | 39.494 | 0,081331 | 22,913 |
| 34 | C | 12 | 4 | 7 | 39.955 | 0,061931 | 21,709 |
| 35 | A | 12 | 4 | 7 | 38.237 | 0,067053 | 25,370 |
| 35 | A2 | 11 | 4 | 7 | 37.489 | 0,049952 | 20,737 |
| 35 | B | 12 | 4 | 7 | 39.537 | 0,081637 | 22,706 |
| 35 | C | 11 | 4 | 6 | 39.633 | 0,069783 | 26,897 |

Houve zero falso positivo. Na primeira rodada, C empatou com A e B e usou 1,2% mais tokens que B. Na segunda, C ficou uma causa abaixo do melhor controle e usou 0,24% mais tokens que B. A comparação de descoberta do segundo piloto não atingiu a meta. A perda surgiu na escolha da primeira entrega, antes de qualquer nota. O pedido de seleção tinha o mesmo hash em A e C nessa entrega. A2 da rodada anterior deixou de escolher o mesmo caminho. Os registros não permitem atribuir a perda à apresentação do histórico.

## Escolha comum, diagnóstico independente

O [EXP-0036](../experiments/EXP-0036.md) separou a escolha de caminhos da consulta em quatro produtos novos. Em cada uma das 12 repetições pareadas, o pedido profissional escolheu quatro de seis caminhos. Só depois os três diagnósticos receberam as mesmas leituras com o respectivo contexto. Doze decisões de escolha custaram 59.486 tokens, US$ 0,084530 estimados e 30,680 s somados. Esse custo é compartilhado e não está nas linhas seguintes.

| Diagnóstico | Confirmações disponíveis | Distintas observadas | Críticas distintas | Distintas sem nota | Tokens | USD estimado | Soma de segundos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A, pedido profissional | 33/33 | 11 | 4 | 4 | 56.944 | 0,066931 | 28,132 |
| B, notas filtradas | 33/33 | 11 | 4 | 4 | 58.889 | 0,072192 | 29,107 |
| C, consulta breve | 33/33 | 11 | 4 | 4 | 58.778 | 0,073614 | 30,300 |

A seleção comum alcançou 33 de 36 oportunidades e 11 das 12 causas previstas. A causa que ficou fora das três seleções não poderia ser encontrada por nenhum diagnóstico. Todos preservaram os mesmos 11 achados, sem falso positivo. C usou 0,19% menos tokens de diagnóstico que B e 3,22% mais que A. Isso atende ao limite operacional de até 5% sobre B. O efeito sobre tokens foi pequeno e não estabelece economia. O diagnóstico com plano fixo não testa vantagem na escolha.

## Limites e decisão

O resultado sustenta oferecer a consulta sob demanda depois de escolher os caminhos. Ela omite os valores de pistas desatualizadas e preserva a origem das elegíveis. A comparação de volume não mede quanto um QA gastaria cadastrando chaves, atualizando confirmações e revisando as respostas. O filtro exato é uma alternativa competitiva quando o histórico já está organizado.

Houve 112 chamadas de campo com resposta válida, sem uso de ferramentas pelos participantes. Cada diagnóstico reiniciou o contexto, com a documentação e as observações previstas. Sonnet 5.6 consta no uso da CLI, com esforço médio solicitado e sem medição do esforço efetivo. Tokens incluem leitura e criação de cache. O preço estimado de tabela varia com o cache e não é uma fatura. As durações somam chamadas, inclusive simultâneas. A preparação do segundo piloto falhou uma vez por resolução local do carregador TypeScript fora do checkout. O diretório foi corrigido antes de iniciar as chamadas.

As missões são simulações estáticas, com gabarito separado das entradas e classificação automática após os lacres. Não substituem uma avaliação de descoberta aberta, um acompanhamento longitudinal real ou uma revisão humana de achados. O campo não avaliou uma skill completa, uso espontâneo, comparação entre versões executáveis ou recuperação sem chaves explícitas. A margem de 5% no EXP-0036 foi de consumo de tokens. Não se demonstrou não inferioridade estatística na descoberta.

## Registro de execução

[Referência e controles](../baselines/continuidade.md). Material bruto, gabaritos e aplicações de medição permanecem fora do repositório. Identificadores SHA-256 dos manifestos locais antes de cada apuração.

| Bateria | Prefixo do manifesto |
| --- | --- |
| EXP-0033 | `c7e0891f1d1c9b8a` |
| EXP-0034 | `e63edbc64f9feef0` |
| EXP-0035, recorte | `ddcbfb3695bb9adf` |
| EXP-0035, campo | `61677c284d23398c` |
| EXP-0036 | `02c2d916504d5cf3` |
