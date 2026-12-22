# Valor da investigação em dez entregas

A pergunta é quanto trabalho a equipe economizou preservando os defeitos que conseguiria demonstrar com uma boa alternativa. Para decidir se uma ferramenta ajuda, compare com a mesma IA usando um pedido profissional, notas e scripts. Confira a [rodada de laboratório](../../evals/results/valor-acumulado.md).

## Como reproduzir

No checkout de desenvolvimento com Node 24 e dependências instaladas, use o resumo sanitizado da rodada. Em PowerShell, rode o comando abaixo.

```powershell
Get-Content -Raw evals/baselines/valor-acumulado.json | npm run --silent engineering -- value
```

Em um terminal com redirecionamento de entrada, use o comando equivalente.

```sh
npm run --silent engineering -- value < evals/baselines/valor-acumulado.json
```

O processo recebe JSON UTF-8 pela entrada padrão, limitado a 64 KiB, e devolve somente o cálculo. Um código de saída bem-sucedido informa que foi possível calcular. Confira `qualityPassed`, `met`, `total` e `targetReached` antes de interpretar os números.

## Preparar a entrada

1. Fixe o modelo, esforço, orçamento, condições, referências, unidade de causa e política de repetição antes do campo. Guarde os registros de cada tentativa conforme a [medição operacional](medicao-operacional.md). A calculadora não verifica a proveniência. Não reconstrua tentativas a partir do total.
2. Separe descoberta sem histórico de reuso autorizado. Lacre os resultados antes de revelar as respostas. Reproduza em estado limpo. Na trilha longitudinal, cada grupo constrói o próprio histórico desde a primeira entrega. Encerre os processos entre versões. Compare a escolha de cenários separadamente do diagnóstico.
3. Selecione previamente a regra para escolher o controle completo mais competitivo. Registre os demais, inclusive falhas. Para identificar o efeito do armazenamento, repita a mesma estratégia com notas simples. Some o esforço humano à parte.
4. Use o formato `investigation-value/1` do [resumo](../../evals/baselines/valor-acumulado.json). Forneça números inteiros entre zero e um trilhão. Use `null` para medições ausentes. Campos extras e séries incompletas são recusados.

| Campo | Unidade e responsabilidade do avaliador |
| --- | --- |
| `discovery` e `continuity` | Uma linha de qualidade para cada trilha, ou `null` para trilha sem medição. Ambas precisam cumprir as metas. |
| `control`, `candidate`, `common` nas linhas de qualidade | Causas distintas reproduzidas por cada grupo e tamanho da interseção. Confronte os identificadores antes de agregar. |
| `critical` e `criticalHits` | Oportunidades críticas previstas e acertos da candidata, incluindo todas as repetições. |
| `reports`, `confirmed`, `reproduced` | Relatos encaminhados e subconjuntos confirmados e reproduzidos. Inclua inconclusivos no denominador. Uma observação repetível pode violar uma expectativa incorreta. |
| `memory` | `criticalChecks` conta verificações críticas sujeitas a conhecimento anterior e `criticalErrors` conta erros nesses casos. Use ambos nulos se não houve medição. |
| `deliveries` | Dez linhas em ordem, com `delivery` de 1 a 10, totais pareados de `control` e `candidate` para cada entrega individual. |
| `tokens` e `usdMicros` | Inclua entrada, saída e cache de todos os agentes e tentativas. Um dólar equivale a um milhão de micros. Arredonde uma vez por grupo e entrega. |
| `ms` e `humanMs` | Milissegundos de trabalho técnico e trabalho humano ativo, respectivamente. Registre preparação, seleção, gravação, leitura, correção, execução, revisão e reprodução. Não some tempo humano e tempo automático como se fossem sequenciais. |

## Como ler

`first` e `second` são entregas isoladas. `fifth` e `last` são os acumulados até a quinta e a décima. `breakEven` é a primeira entrega em que os três custos técnicos acumulados estão iguais ou menores e pelo menos um é menor. `measured` exige todas as medições técnicas. Um custo ausente torna seu acumulado desconhecido. Empatar em zero não demonstra redução percentual.

| Metas | Condição |
| --- | --- |
| 1 a 4 | Preservar cada causa do controle, alcançar 100% das oportunidades críticas, precisão e reprodução de pelo menos 98% cada. |
| 5 e 6 | Economizar pelo menos 20% em tokens e em tempo técnico na segunda entrega. |
| 7 e 8 | Economizar pelo menos 30% em tokens e em preço no acumulado de dez entregas. |
| 9 | Economizar pelo menos 20% no tempo humano acumulado. |
| 10 | Conferir ao menos um caso crítico exposto à memória e não registrar erro crítico. |
| 11 | Atingir equilíbrio até a quinta e ter vantagem no acumulado final, sem piorar nenhum dos três custos técnicos. |
| 12 | Consumir menos tempo técnico total, já incluídas as operações de memória. |

Cada meta vale um ponto quando verdadeira. Valores falsos e ausentes permanecem no denominador. Exija 11 de 12, custos técnicos completos e aprovação das metas 1 a 4 e 10. Os custos são correlacionados. Os pontos não representam ganho percentual de desempenho. Uma vitória aritmética exige revisão e confirmação em casos independentes antes de qualquer adoção. Consulte os [critérios de excelência](../criterios-excelencia.md) e o [ADR 0054](../arquitetura/decisoes/0054-valor-investigacao.md).
