# Revisão dos 122 avisos de manutenção

A inspeção da revisão `344a6ea` registrou 122 avisos. A política anterior
permitia concluir a validação com avisos documentados. Os limites de tamanho,
profundidade e complexidade estrutural eram verificados separadamente.
Os dois resultados podiam, portanto, coexistir.

| O que a ferramenta sinalizou | Antes | Depois | O que mudou |
| --- | ---: | ---: | --- |
| Exportações e tipos sem uso detectado | 46 | 0 | Conferimos os consumidores. Símbolos internos ficaram privados e reexportações sem uso foram retiradas. A instalação do pacote é testada em um projeto separado. |
| Funções com mais de quatro parâmetros | 39 | 0 | Argumentos relacionados ganharam nomes. Quem chama a função consegue distinguir valores antes identificados pela posição. |
| Decisões difíceis de acompanhar | 26 | 0 | Separamos decisões de busca, planejamento, comparação e leitura de resultados em funções menores. |
| Conversões de tipo a revisar | 11 | 0 | Validamos entradas, deixamos o compilador inferir tipos e documentamos os pontos em que a validação depende do fluxo. |
| **Total de avisos** | **122** | **0** | Cada novo aviso bloqueia a validação. |

## O que muda no uso

Ao contar botões, um papel escrito como `buton` podia resultar em zero.
Agora a ferramenta explica o erro. Uma contagem zero continua válida quando
o papel foi escrito corretamente e a tela realmente não possui aquele elemento.

Na execução de um plano, a ferramenta verifica a estrutura inicial e valida as
ações à medida que são executadas. Se a terceira ação for inválida, as
observações das duas primeiras continuam disponíveis. A leitura de registros
locais também mantém uma premissa sobre o formato usado pelo gravador.
Uma justificativa de tipo documenta a premissa e exige revisão.

## Como conferir

Execute `npm run inspect:maintainability` e consulte
`artifacts/engineering/maintenance.json`. Para ver todos os controles
juntos, gere o [painel](observatorio.md). Os limites da análise são os
[mesmos da política de manutenção](controles.md).

A contagem indica pendências das regras automatizadas. Para avaliar a
descoberta de defeitos, use os [critérios de excelência](../criterios-excelencia.md)
e casos reservados para avaliação cega.
