# Tempo para abrir a missão e ler quatro manuais

[EXP-0065](../experiments/EXP-0065.md) · [Referência](../baselines/leitura-conjunta.md) · 22/12/2026

| Percurso | Pares | Mediana individual | Mediana conjunta | Redução | p95 individual | p95 conjunto |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Com inicialização | 12 | 146,23 ms | 128,24 ms | 12,30% | 168,26 ms | 161,35 ms |
| Conexão aberta | 120 | 25,90 ms | 10,38 ms | 59,91% | 29,76 ms | 11,56 ms |

A mediana do percurso aquecido caiu 59,91% e o p95 também melhorou. A referência realizou cinco chamadas de consulta por percurso, a candidata duas. Cada lado entregou os mesmos 528 textos numerados, incluindo as mudanças entre pedidos. A extensão [opcional de leitura](../../docs/cliente-investigacao.md#ler-documentos-curtos-em-conjunto) cumpriu o critério de 30% na conexão aberta.

O teste de contrato recusou a nova forma na base. Na candidata, os testes exercitam a conexão real, limites exatos, duplicações, caminhos não autorizados, textos sensíveis, falha de um membro e mudanças de sessão, missão e conteúdo. Requisitar um lote gera uma operação e contabiliza cada fonte entregue.

Os 120 pares aquecidos compartilham 12 pares de processos. A primeira chamada continua dominada pela inicialização. O ensaio não separa a economia de transações da leitura concorrente e das demais mudanças internas. Usar apenas as fontes necessárias. O empacotamento pode aumentar o volume de resposta, especialmente se uma única seção já bastaria.
