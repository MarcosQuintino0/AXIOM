# EXP-0001 · Avaliação do mapa de cobertura

Em 15/12/2026, a projeção local acertou as decisões de cobertura e de execução nos 150 critérios da reserva de confirmação. A avaliação também mostrou duas limitações práticas. O inventário pode perder telas dinâmicas e o relatório externo depende de alguém que confira a asserção e a fonte da regra.

## O que foi medido

O [protocolo](../experiments/EXP-0001.md) mede a fidelidade da projeção sobre critérios conhecidos. A referência `82fa03fb355bad4d78a40104092c1a88003c3de9` tem cobertura por missão, sem o mapa de produto. Não há percentual de melhoria comparável. A investigação de defeitos permaneceu congelada.

A candidata congelada para a confirmação tem SHA-256 `082ef9131f4e2920c6722ecf47417a387dc402b115d6f3b36cf5b583506d9410`. Para identificar o recorte local sem commit, ordenar os caminhos relativos a `src` com barras comuns e extensões `.ts`, `.mjs` e `.css`. Para cada arquivo, alimentar SHA-256 com o caminho, um byte nulo, o texto UTF-8 sem retornos de carro e outro byte nulo. Os testes e exemplos ficam fora do identificador. O ensaio usou Windows, Node 24.11.1, Chromium e arquivos sintéticos em área separada. Os gabaritos e avaliadores foram fixados antes do uso de cada executável.

## Primeira reserva

A primeira candidata, `d019ec58628a6fa6b039dd8b59bf3069db427ecbdce64877735fa20df616ba70`, **não passou** pelo gabarito inicial. Houve 20 chamadas em 16,03 segundos para cinco domínios, com três execuções iguais e uma permutação em cada domínio.

- 96 dos 120 critérios chegaram ao relatório. Foram 50 cobertos e 46 sem cobertura. Todas as 96 decisões de automação coincidiram, com 54 vínculos creditados e 53 recusados. As oito falhas e quatro instabilidades também coincidiram. O JSON e os dois HTML permaneceram idênticos nas quatro variantes de cada produto emitido.
- O lote de 24 critérios continha uma observação de outro produto. O avaliador esperava uma importação parcial. A CLI rejeitou o catálogo inteiro em todas as quatro chamadas. Treze coberturas esperadas ficaram sem relatório. O comportamento foi mantido para que o operador corrija a origem antes de gerar uma visão misturada.
- O avaliador esperava oito verificações atuais sem a descrição do que foi comparado. Elas ficaram inconclusivas. O avaliador também excluía quatro resultados instáveis do total de verificações. O mapa contabiliza que houve comparações atuais e sinaliza a divergência em separado. Por isso o total foi 37 diante de 41 esperados.
- Dos 500 apontamentos brutos, 384 eram buscas textuais que incluíam o painel oculto da outra camada, 80 eram reflexos nos totais, 32 repetiam as oito divergências de execução e quatro eram recusas. Em 32 HTML conferidos a 320 px, nenhum outro produto ou camada ficou visível na abertura.

Preservamos os dados, a avaliação original e as regras do produto. A candidata seguinte separou uma função para satisfazer a regra estrutural e ajustou formatação. Antes de abrir outra reserva, explicitamos os requisitos de isolamento, de comparação revisada para verificação manual e automatizada, a interpretação de instabilidade e a diferença entre arquivo autocontido e camada visível.

## Confirmação independente

Um segundo avaliador preparou entradas e respostas sem ler o motor, os testes ou a primeira reserva. O manifesto tem SHA-256 `c3b20666a41c60c6857ce31279e16b91d34c9b7999874ef12d6e71cbc3399f5a`. Foram 43 chamadas em 36,37 segundos somados. Três repetições por catálogo. O agrupamento de todos os domínios e as repetições não criam decisões adicionais.

| Medida | Resultado |
| --- | --- |
| Domínios | Microfilmes, compostagem, observatório, vitrais e herbários, este último sem interface |
| Diversidade | 30 perfis de decisão, incluindo 19 controles negativos, repetidos em cinco conjuntos de regras. São 150 efeitos, 160 vínculos e 175 tentativas |
| Cobertura | 85 dos 120 critérios elegíveis, 70,83% neste recorte sintético |
| Decisões | 85 créditos e 65 critérios sem crédito. Zero falsos créditos e zero omissões de automação |
| Fora da base de automação | 10 critérios manuais aprovados e 20 pendências |
| Verificação atual | 50 de 130 aprovados, com 10 falhas e 10 resultados instáveis |
| Isolamento | 6 de 6 catálogos de produto ou organização divergente recusados sem exportação |
| Repetibilidade | 33 renderizações positivas com JSON e dois HTML idênticos para a mesma entrada. Percentuais, contagens e vínculos conferidos por área, módulo e camada |

Houve três apontamentos brutos no mesmo controle de fontes parciais. O gabarito esperava uma fonte parcial ao truncar um arquivo de JavaScript. Os dois manuais já apareciam como parciais antes da alteração por usarem leitura de marcadores. O inventário confirmou dois registros com `document-explicit-markers-only` e um com `item-limit-reached` e mil sinais. O acréscimo foi de uma fonte, totalizando três nas três rodadas. A divergência foi classificada como erro do gabarito. Não houve ajuste retroativo da nota nem reexecução após o diagnóstico.

## Uso em sistemas locais

As três primeiras linhas usam aplicações de laboratório executadas em cópias isoladas, com uma verificação de tela no Chromium e uma de API por sistema. As seis comparações passaram. Deixamos uma lacuna de backend por aplicação. Cada mapa mostrou 1/1 no frontend e 1/2 no backend. Essas frações descrevem somente os três critérios escolhidos.

| Aplicação | Resultado observado | Limite |
| --- | --- | --- |
| Acervo | Um exemplar livre de AC-12 e devolução em 26/12/2026 | 13 sinais, uma tela e cinco operações propostas |
| Oficina | Agenda às 11h e agendamento às 11h45 | 12 sinais, uma tela e cinco operações propostas |
| Atlas | Indicador 50 e estado Parcial | 15 sinais. As fontes declaradas não revelaram as operações ao coletor |
| Cedro | 27 sinais em 11 fontes de Vue, Spring, testes e documentos. A revisão propôs cinco critérios de tela e dez de operação | Sem execução da aplicação. Nenhum crédito. As 15 propostas ficaram em revisão |
| Calibra | Seis testes passaram no controle externo. Com revisão separada antes de conhecer os resultados, T1 e T3 foram aceitos e os demais ficaram sem crédito | 1/2 por camada no nível do modelo de tela e das funções. Sem prova de DOM, HTTP ou persistência após reinício |

No Calibra, um teste aceitava qualquer objeto, um só conferia o status 201, um comparava o valor consigo mesmo e um fixava uma cor ainda em discussão. O revisor identificou as quatro limitações. O coletor reconheceu duas operações documentadas e nenhum componente de tela. A revisão acrescentou a tela a partir da política. Nenhum resultado externo foi atribuído automaticamente a um vínculo. O mapa indicou zero verificações atuais, como esperado.

## Interface e custo

- A demonstração Horizonte é fictícia, inclusive nas quatro falhas. No Chromium e no Firefox 153, sem rede e sem JavaScript, os ensaios em 320, 390, 768, 820 e 1.366 px abriram 50 módulos e 155 detalhes por navegador ao somar as larguras. Sem rolagem horizontal no ensaio. O aplicativo Remote em um telefone físico não foi ensaiado.
- Os dois PDFs têm seis páginas cada. A extração do texto encontrou os 29 identificadores de frontend e os 34 de backend em suas respectivas camadas. A página de Pedidos foi conferida visualmente.
- Duas gerações de 10 mil critérios em 100 módulos, com 8 mil vínculos, levaram 1,95 e 1,66 segundos. Ordem invertida, mesma impressão digital do relatório. Cada HTML ocupou cerca de 12 MB. Não medimos a navegação desse volume em um celular. Prefira recortes por módulo em entregas grandes.
- A geração determinística local não chama IA. Custo de inferência, duração da revisão humana e ganho de produtividade por projeto não foram medidos. A amostra não estabelece a cobertura total de aplicações desconhecidas.

## Controles de engenharia

Os 15 controles de `npm run check` passaram sem avisos, com 579 testes aprovados, zero falhas e nenhum teste ignorado. O conjunto completo levou 312,47 segundos na fase de testes. Nas rodadas anteriores, corrigimos registro do comando, formatação, complexidade e manutenção sem alterar os limites do projeto.

Passaram os 54 testes específicos, com 99,32% das linhas e 94,23% das ramificações de `src/modules/product-map` exercitadas pelo c8. Essas porcentagens descrevem o código do mapa, não as aplicações analisadas. A revisão independente confirmou as correções de identificação de entrega, passo e enunciado, comparações vazias ou circulares, mistura de resultados, histórico e limites do inventário.

Para repetir os controles locais com Node 24 e Chromium preparados, execute na raiz do QA Intelligence.

```sh
npm run check
npx c8 --all --src src/modules/product-map --include "src/modules/product-map/**/*.ts" --exclude-after-remap --reports-dir artifacts/map-coverage --reporter=text-summary node --import tsx --test --test-concurrency=1 "tests/**/product-map*.test.ts"
```

As entradas cegas permaneceram isoladas do repositório e não fazem parte da suíte rotineira. Uma nova mudança nas decisões de crédito pede outra reserva.

Conferimos os 206 arquivos de JavaScript e CSS compilados contra a cópia congelada. Todos eram idênticos. No exemplo incluído no projeto, `scan` e `render` do rascunho produziram o mesmo relatório, com duas pendências e nenhuma base. O catálogo de exemplo já revisado produziu 2/4 no frontend e 3/4 no backend, com uma falha por camada.

O [guia de uso](../../docs/mapa-cobertura.md) descreve os comandos e as condições de crédito. Não há autorização implícita para acessar um produto, publicar dados nem promover uma versão.

## Revisão de integração

Os resultados acima identificam o executável congelado do ensaio, anterior aos ajustes de integração. Na revisão de `c7ea44a`, dois testes de regressão falharam antes da correção. A ponte de missões aceitava uma tentativa de guardar o resultado de uma tecla pressionada e recusava a busca por um elemento vazio em uma lista. A correção consulta as ações aceitas pelo executor e diferencia listas de texto a partir da observação gravada. Os 20 testes do adaptador passaram. As decisões dos catálogos externos, avaliadas na reserva, não mudaram. Não se atribui a avaliação cega à nova revisão da ponte.

A primeira CI do Windows indicou divergência de fim de linha nos exemplos HTML e Markdown. O checkout desses exemplos passou a usar LF. Na base de investigação, acrescentamos testes para limites e reservas de tokens. A detecção de mutações em `src/core/policy.ts` passou de 71/93 na primeira CI para 92/93 no ensaio local, sem alterar o código da política nem as metas de qualidade.
