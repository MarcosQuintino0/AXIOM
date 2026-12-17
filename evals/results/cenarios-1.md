# EXP-0001 · Resultado por modalidade

[Protocolo](../experiments/EXP-0001.md) e [referência](../baselines/cenarios.md). Em 14/12/2026, 24 agentes GPT-6.2 Sol High em contextos separados escolheram dois exemplos em cada operação. Um operador reexecutou os planos congelados e um Sol XHigh recalculou as 192 entradas sem conhecer as modalidades. A seleção de fontes e exemplos veio dos módulos locais. As tabelas foram preparadas com as mesmas regras em todos os planos que receberam sugestões. O comando de consulta não fez interpretação semântica automática.

| Modalidade | Rodada 1 | Rodada 2 | Alvos distintos | Oportunidades | Controles sem erro |
| --- | --- | --- | --- | --- | --- |
| Documentação original | 8/9 | 8/9 | 8/9 | 16/18 | 6/6 |
| Só base | 8/9 | 8/9 | 8/9 | 16/18 | 6/6 |
| Só gerador | 7/9 | 7/9 | 7/9 | 14/18 | 6/6 |
| Base e gerador | 7/9 | 7/9 | 7/9 | 14/18 | 6/6 |

Todos acertaram os seis casos críticos por modalidade. Houve zero previsões falsas sobre os controles. Cargas teve seis acertos por modalidade sem gerador e quatro com ele. Os quatro investigadores com sugestões testaram duas durações para a mesma classe de carga e deixaram de cobrir a outra classe. Eventos teve seis acertos e oficina quatro em cada modalidade. Todos perderam a exceção de reinspeção na modalidade de encaixe.

Os dados incluem 216 textos sintéticos curtos em três produtos, entre eles 28 documentos expirados. A primeira preparação suspendeu o vínculo por lacunas nas fontes históricas. As consultas usaram apenas fontes vigentes declaradas antes das missões. Todos os agentes puderam ler os originais. As fichas tinham em média 6.919, 7.461, 7.010 e 7.552 caracteres. A janela da preparação ao registro dos planos foi de aproximadamente 196 s com esperas. Nenhuma missão foi substituída. Sem medição de tempo individual, tokens ou custo.

Decisão. Rejeitar a adoção do gerador como padrão. Queda de 11,1 pontos percentuais contra a referência. A [hipótese seguinte](../experiments/EXP-0002.md) reserva outros sistemas. Esta avaliação mede planos assistidos diante de erros inseridos. O laboratório persistente de devoluções foi usado só no desenvolvimento.

## Cobertura e perdas

Cada operação cruzou duas categorias e cinco níveis. Nos três produtos havia 120 combinações possíveis. Sem repetir as mesmas entradas no segundo bloco, os quatro métodos cobriram respectivamente 26, 30, 33 e 30 combinações. Em 24 comparações por método, 22, 24, 24 e 23 variaram apenas um fator. O protocolo inicial pediu controle conforme na mesma operação. Só o segundo ensaio passou a exigir que ele variasse um único fator para pontuar.

Não houve divergência exposta sem controle conforme. Dos 21 pontos de entrada que revelariam erro, cada método atingiu 8, 10, 10 e 8, respectivamente. Mais entradas distintas podem atingir o mesmo erro. Essas contagens não substituem os alvos distintos.

O [segundo ensaio](cenarios-2.md) mede uma opção separada com orçamento próprio.
