# Piloto de mutação em 14 de dezembro de 2026

**Três casos novos detectaram mais sete mutações.** A amostra passou de 118 para 125 mutantes mortos entre os mesmos 126 gerados, ganho de 5,56 pontos percentuais. Nenhum mutante morto na referência voltou a sobreviver. O código dos dois arquivos de produção ficou intacto.

## Resultados por arquivo

| Escopo | Gerados | Mortos antes | Sobreviventes antes | Mortos depois | Sobreviventes depois | Taxa antes | Taxa depois |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `src/core/policy.ts` | 61 | 56 | 5 | 61 | 0 | 91,80% | 100,00% |
| `src/tools/form-signals.ts` | 65 | 62 | 3 | 64 | 1 | 95,38% | 98,46% |
| **Total** | **126** | **118** | **8** | **125** | **1** | **93,65%** | **99,21%** |

A taxa é a soma dos mortos dividida pela soma dos gerados. O único equivalente identificado por revisão manual permaneceu entre os sobreviventes em ambas as seleções. O Stryker não informou mutantes ignorados, erros de infraestrutura ou tempos excedidos. O executor de comandos não diferencia ausência de cobertura de sobrevivência.

## Que lacunas apareceram

| Mutantes nesta rodada | Comportamento que os testes passaram a distinguir | Novas mortes |
| --- | --- | ---: |
| 13 e 17 | Quando a URL falta, a política deve indicar o campo ausente antes de chamar o analisador de URL. Um mutante removia o diagnóstico. | 2 |
| 33, 34 e 35 | A ausência de descrição da missão deve produzir a mensagem de missão inválida. Um erro acidental ao usar `trim` em um valor ausente não satisfaz a regra. | 3 |
| 108 e 109 | Um rótulo sem interação não recebe alerta de teclado por ter índice de tabulação negativo. Um botão com o mesmo índice recebe o alerta. | 2 |

O mutante 110 substitui `tabIndex !== undefined` por `true` na condição de teclado. No domínio declarado, `number | undefined`, a comparação seguinte `tabIndex < 0` já é falsa quando o valor é `undefined`. Para um número, a condição retirada sempre seria verdadeira. O resultado é equivalente nesse domínio. O caso de índice ausente também foi exercitado. Não foi criada exclusão no Stryker.

## Como foi medido

- Fontes e testes originais da revisão `fb06551eaca3e7a31f4968d6194e7d283ee534d5`. Windows, Node 24.11.1, npm 11.6.2 e StrykerJS 10.1.1. Um trabalhador, dados sintéticos e arquivos temporários.
- Primeira execução exploratória da referência com nove testes em cerca de 30 s. Depois, a seleção ampliada com 12 testes levou 29,705 s e a repetição da referência levou 26,270 s. Os dois tempos precisos vêm de `summary.json`. A repetição confirmou 118 mortes. As durações são observações individuais, sem conclusão de desempenho.
- Comparei fontes, identificadores, operadores, posições e substituições dos dois relatórios JSON finais. Os 126 mutantes coincidiram. Nas sete novas mortes, a saída do Node identificou o caso novo correspondente. Os dois testes da aritmética do relatório foram executados separadamente da seleção mutante.
- Uma tentativa preliminar com um teste de integração exigiu um recurso compilado do guia HTML ausente naquele checkout. Ela não entrou nas medições. A amostra final usa apenas os testes unitários dos dois alvos.
- Os sobreviventes orientaram os [novos testes](../../tests/unit/mutation-behavior.test.ts). A avaliação é de desenvolvimento, sem reserva cega. Não medimos quantos defeitos reais uma skill encontra, falsos positivos em outros sistemas, custo de modelos ou tokens.

## Decisão

Manter o [piloto reproduzível](../../docs/engenharia/mutacao.md) como medição periódica. Tanto a referência quanto a seleção ampliada superaram 80% no total e 90% no arquivo crítico. As metas não identificariam sozinhas as sete lacunas. Ampliar a variedade de módulos e examinar sobreviventes antes de tornar os limites obrigatórios. O resultado não estima a eficácia de toda a suíte nem de todo o núcleo.
