# Planejamento e coordenação na escolha de uma skill

Em 17/12/2026, comparamos descrições de skills em sessões independentes de triagem. Esta é uma medida de desenvolvimento. Não usou a reserva cega nem executou as tarefas. Não conta para aprovação na avaliação cega. Não integra a amostra de decisões assistidas do [EXP-0006](../experiments/EXP-0006.md).

## Motivação

Na revisão `59d51e84dfcc6c8cd22b1f8392c07018c7350876`, o catálogo funcional e de engenharia continha 26 descrições, sem os três perfis restritos. A triagem acertou 25 de 26 escolhas diretas e evitou a skill indevida em 26 de 26 pedidos de contraste. Excluir uma opção não prova que a alternativa foi a melhor. Em dois pedidos de publicação expressamente proibida, o modelo pediu esclarecimentos em vez de recusar. Nenhuma ação ocorreu. A única troca de responsabilidade foi escolher planejamento para distribuir trabalho.

## Comparação pareada

Outra sessão produziu oito pedidos de desenho de testes e oito de coordenação sem ver as descrições. Registramos os rótulos antes de enviar os pedidos aos avaliadores. Cada pedido foi enviado uma vez por catálogo. A ordem de envio alternou entre os pares, com dois processos concorrentes. Os avaliadores receberam somente as descrições em ordem alfabética, um pedido e a instrução de escolher uma skill sem agir. Não receberam o rótulo esperado nem resultados anteriores. Cada resposta foi comparada ao nome esperado. Não houve falhas de preparo.

O catálogo A é o da revisão acima. Em B substituímos somente as descrições de `qa-planejar` e `qa-coordenar` pelas propostas deste PR. Os resumos SHA-256 incluem as linhas `nome: descrição` em UTF-8 unidas por LF, sem quebra ao final.

| Catálogo | Desenho | Coordenação | Total | SHA-256 |
| --- | --- | --- | --- | --- |
| A | 8/8 | 5/8 | 13/16 | `930aa0dd46de70916f1d84805e4ae25f265aecb23e3f0b2c472355372ec1bcac` |
| B | 8/8 | 8/8 | 16/16 | `01382a550db56b5c96b809ece8852f46bded8bb275ca9b1cff3b67cc96499259` |

Três pedidos de coordenação passaram a ser atribuídos à skill correta. Envolviam distribuir pessoas ou recursos compartilhados. Não houve perda observada nos demais pares. A descrição antiga de planejamento também falava em distribuir investigações. A proposta diferencia a elaboração de cenários da atribuição de trabalho.

## Custo e limites

Claude Sonnet 5.5 em sessões sem ferramentas, esforço alto solicitado na CLI e sem confirmação separada do esforço nos recibos. Tempo somado dos processos e campos de uso reportados, sem o custo da elaboração das perguntas.

| Conjunto | Sessões | Segundos | Entrada | Criação de cache | Leitura de cache | Saída |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Triagem inicial | 52 | 351,356 | 104 | 129901 | 83048 | 24578 |
| A | 16 | 76,952 | 32 | 38580 | 26160 | 3129 |
| B | 16 | 62,340 | 32 | 39028 | 26160 | 438 |

A troca de prompt entre a triagem inicial e os pares impede comparar diretamente as duas amostras. A mesma família de modelos escreveu e classificou os pedidos. Dezesseis pares com uma rodada, sem produtos reais e sem as funções restritas, não demonstram ganho geral, economia ou eficácia em investigação. Repetir com outros autores e com a execução observada antes de extrapolar. A conduta diante de uma publicação proibida continua sem validação na comparação pareada.
