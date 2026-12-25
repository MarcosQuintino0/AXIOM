# Limpeza geral de testes · pouco a cortar

## Hipótese e meta

Há testes unitários demais e repetidos, presos a detalhes. Um corte geral deixaria a suíte menor e mais fácil de manter sem perder proteção de comportamento. Teste só sairia se os defeitos que ele pega continuassem sendo pegos.

## Como foi medido

Cada área plantou defeitos pequenos (condição invertida, limite trocado, chamada removida) e comparou o que a suíte antiga e a nova pegavam. Em `maintenance`, da automação, a escolha foi sistemática: 60 defeitos sorteados antes de rodar, na proporção do tamanho de 80 arquivos, contra 311 testes. A matriz defeito por teste apontou os candidatos, e os corpos deles foram lidos.

## Números

- `maintenance`: 42 defeitos pegos e 18 não. Só 7 foram pegos por um único teste, e 79 testes não pegaram nenhum.
- A regra mecânica apontou 205 candidatos. Lidos, sobraram 6 confirmados (1,9% dos 311 testes), abaixo dos 15% fixados para continuar. Saiu a única repetição real. Os 5 só de apresentação ficaram.
- No resto da automação analisada, casos repetidos foram juntados: geração de projetos de 24 para 21 testes e arte do mapa de 5 para 1.
- Desempenho: de 424 para 419 testes, cerca de 25 s a menos.
- Segurança: de 178 para 170 testes.
- AXIOM: de 262 para 258 testes.

## Limites da medição

- 60 defeitos são poucos para 311 testes. Um conjunto contido em outro não prova repetição, e não pegar nenhum não prova que o teste é inútil.
- Um defeito por vez. Os testes de navegador ficaram fora da matriz, e `benchmark` e `exchange` também.
- Parte das áreas da automação (`api`, `access`, `audit`, `promotion`, `review`, `toolkit`, `decision`, `oracle`, `rules` e `risk`) não foi medida.
- A revisão independente achou dois cortes que perdiam proteção e que os defeitos do autor não mostraram: o número de recusas antes de desistir e um aviso falso em ferramenta de texto. Os dois voltaram.
- Base medida: `ddb1456`. Sem limite de tokens fixado antes e sem medição do custo.

## Decisão

A hipótese não se confirmou. Não fazer nova limpeza geral. Cortar testes só quando uma arquitetura for trocada, junto com ela.

## Lacunas que ficaram

Dos 18 defeitos não pegos em `maintenance`:

- 6, na comparação de contratos, são pegos pelos testes próprios dela, fora dos 311.
- 2 ganharam teste: a nota de lacuna da regra no mapa e o bloqueio que só cita um arquivo na ficha.
- 1 não muda o comportamento: em `contract-keywords.ts`, os valores chegam já validados e as duas condições dão o mesmo resultado.
- 9 continuam abertos: ordem de duas listas e da fila de impacto, e contagens ou textos do relatório HTML (`map/gaps.ts`, `render-gaps.ts`, `render-modules.ts`, `render-operations.ts`, `render-reports.ts` e `render-reviews.ts`).
