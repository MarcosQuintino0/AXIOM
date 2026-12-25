# Triagem técnica da V30 com cinco vagas

[Protocolo](../experiments/2026-12-25-cinco-referencias.md) ·
[Referência](../baselines/2026-12-25-cinco-referencias.md)

## Alternativas

A [V29](2026-12-25-selecao-conhecimento.md) antecipou fontes, mas perdeu
um defeito e gerou um falso alarme na repetição. O protótipo externo da V30
manteve até cinco trechos completos. Na triagem de A a D, a consulta por
prefixos e frequência inversa obteve 20 de 72 provas integrais. Somar pares
compartilhados entre trechos deu 25. Dar peso duplo aos dois primeiros
pares de cada linha deu 26. Manter o primeiro resultado original antes de
reordenar também deu 26. Manter os dois primeiros deu 24. A opção sem
posição fixa perdeu sete provas contra dez e a que retém o primeiro perdeu
oito. A melhor teve 13 ganhos e três perdas contra as cinco usuais.

## Como repetir a comparação técnica

A referência do Core usa o pedido genérico de investigação, o título e
a descrição. A seleção local usa o título e a descrição, sem a frase
genérica. O ensaio compara o conjunto dessas mudanças. Usar somente
linhas normais vigentes de uma única fonte concedida, sem conflitos,
decisões, linhagem ou exclusões. Normalizar como a busca e retirar
palavras com até dois caracteres. Contar a frequência por linha dos
prefixos de até cinco caracteres e dos pares consecutivos de palavras
inteiras. O peso é `ln((total de linhas + 1) / frequência)`.

Somar uma vez o peso de cada prefixo em comum com o pedido e três por
par em comum. Selecionar uma linha por vez, priorizando a maior soma
positiva e usando a ordem da visão carregada em empates. A partir da
segunda seleção, somar o peso de cada par já presente em alguma linha
selecionada. Dobrar a contribuição dos dois primeiros pares distintos
da linha candidata. A proposta pode formar cadeias irrelevantes e
confundir palavras diferentes com o mesmo começo.

O módulo de laboratório reproduziu as listas de triagem nas 80 tarefas
antes de rodar em F e G. Ambos eram inéditos, com oito acervos sintéticos
e 346 linhas no total. O seletor só recebeu textos, IDs e consulta.
As saídas foram fixadas antes da correção. Conferir um conjunto mínimo
completo por pedido, admitindo alternativas. Dois corretores por lote.
Nenhuma sessão de operador nesta etapa. Contexto estimado com dados de
citação, texto, pontuação, relações e escopo, máximo de 3.150 caracteres
em F e 3.128 em G. O limite era 6.000.

## Provas completas na primeira busca

| Lote | Cinco usuais | Dez usuais | V30 | Ganhos e perdas contra cinco |
| --- | ---: | ---: | ---: | ---: |
| A a D, triagem | 16/72 | 25/72 | 26/72 | 13 e 3 |
| F | 12/20 | 14/20 | 14/20 | 4 e 2 |
| G | 8/20 | 16/20 | 11/20 | 4 e 1 |

## Decisão

A V30 recuperou cinco provas líquidas a mais que a referência de cinco
nos 40 pedidos inéditos. Ficou cinco atrás da lista de dez. Em F houve
duas perdas contra cinco e empate com dez. Em G o ganho foi de 15 pontos
contra cinco, abaixo dos 20 planejados. Encerrar e descartar o protótipo.
A mudança dos domínios e do formato das tarefas impede somar os resultados
novos aos de A a D.

Os 15 testes do módulo local passaram. As duas divergências sobre conjuntos
de fontes em G foram arbitradas antes da pontuação. Opus 5.6 medium
consumiu 26.339 tokens incluindo cache e US$ 0,1928 na implementação.
Sem medição financeira dos corretores, sem operadores ou dados privados.
A amostra de desenvolvimento não prova eficácia de investigação.
