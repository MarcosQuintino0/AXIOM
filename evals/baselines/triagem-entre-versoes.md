# Referência · Triagem complementar de divergências entre versões

O [EXP-0032](../experiments/EXP-0032.md) reutiliza as versões, os históricos e as referências de julgamento do [EXP-0030](trajetorias-anteriores.md), nos mesmos quatro sistemas sintéticos do [EXP-0031](recombinacao-de-trajetorias.md). São 240 episódios de uso gravados na versão anterior, 60 por sistema. Os créditos de campo de A (pedido profissional comum) e ABC (união dos três braços) servem para medir sobreposição após lacrar a revisão. [Placar e custódia](../results/triagem-entre-versoes.md).

## Reexecução e escolha dos representantes

1. Executar cada episódio em cada versão a partir do seu estado inicial, com as mesmas operações e na ordem original, até o último passo. Comparar o par estado e resultado por igualdade estrutural de JSON, ignorando ordem das chaves e preservando posições nas listas. Guardar no máximo o primeiro desvio de cada episódio.
2. Agrupar separadamente por sistema. A assinatura combina o nome da operação final do prefixo com o conjunto ordenado de diferenças distintas. Cada diferença guarda o caminho tipado por chave de objeto ou posição de lista, a espécie de alteração e o tipo ou par de tipos. Posições em listas usam um marcador comum. Uma chave de objeto como `"0"` conserva o nome e seu tipo de segmento.
3. Para objetos ou listas do mesmo tipo presentes nos dois lados, comparar recursivamente. Registrar adições, remoções e mudanças de tipo na raiz afetada, preservando a distinção entre ausência e `null`. Em uma troca de valor escalar, guardar o caminho e o tipo. Ordenar as diferenças pela comparação padrão de strings do Node.js após serialização estruturada, sem ponderar pelos valores.
4. Representar cada grupo pelo episódio com menos ações até o primeiro desvio. Desempatar pela ordem no histórico. Conservar os índices de todos os membros para auditoria. A fila paga por cada representante e seu prefixo. O seletor usa operações e transições de ambas as versões. Regras, juiz e créditos ficam fora da seleção.

## Controles com a mesma cota de casos

| Fila | Seleção em cada sistema |
| --- | --- |
| Prefixos mais curtos | Ordenar pelo número de ações até o primeiro desvio e desempatar pela ordem no histórico. |
| Sorteio simples | Tomar o prefixo de uma permutação aleatória, sem reposição. |
| Uma ocorrência por operação primeiro | Percorrer a mesma permutação do sorteio simples. Tomar a primeira ocorrência de cada operação até atingir a cota e preencher eventual saldo com os episódios restantes, na ordem da permutação. |
| Integral, referência | Manter todos os primeiros desvios, fora da comparação com cota igual. |

A cota de cada controle é o número de grupos no respectivo sistema. Os dois controles com sorteio usam as sementes inteiras de 1 a 32 e a mesma permutação Fisher–Yates para cada par sistema e semente. O gerador parte da semente como estado de 32 bits e soma `0x9e3779b9` módulo 2³² antes de aplicar o misturador fmix32, com deslocamentos lógicos de 16, 13 e 16 bits e multiplicadores `0x85ebca6b` e `0xc2b2ae35`. Para sortear um índice, descartar as palavras a partir do maior múltiplo do tamanho do intervalo que caiba em 2³² e usar o resto da divisão das demais. Cada semente soma causas distintas dos quatro sistemas. As sementes variam a seleção sobre a mesma amostra.

## Revisão cega e apuração

- Lacrar as filas, o custo da preparação e os quatro pacotes antes da revisão. Usar rótulos opacos. Para cada sistema, entregar somente o contrato vigente, o estado inicial e as operações e transições da versão atual até o primeiro desvio. Isolar revisores da v1, das assinaturas, das filas de controle, dos créditos e do juiz. Cada revisor classifica o último passo como defeito, diferença legítima ou inconclusivo.
- Exigir regra, impacto, esperado e observado para cada alegação de defeito. Ancorar os dois valores no mesmo JSON Pointer em `state` ou `result` e marcar presença separadamente. Lacrar todas as decisões antes da apuração. Somente os representantes lacrados recebem julgamento cego.
- Conferir os lacres e a elegibilidade das 24 entregas do EXP-0030. Refazer a seleção sem o juiz e exigir correspondência com os índices, prefixos e rótulos lacrados. Reexecutar o histórico e só então cruzar as filas e revisões com o juiz e os créditos anteriores.
- Na comparação mecânica, creditar uma causa se o primeiro desvio ocorre com estados anteriores iguais e a v1 contém, no ponteiro oficial do efeito, o valor esperado pelo juiz e restaurado por intervenção isolada na v2. Contar causas distintas por sistema e fila. Comparar as médias dos controles com sorteio e o total determinístico dos menores prefixos.
- Na confirmação cega, exigir que o observado coincida com a transição da v2, que o esperado coincida com a saudável e que uma única intervenção de causa restaure o esperado no próprio ponteiro do relato, a partir do estado anterior. Isso permite crédito em campo alternativo com causalidade demonstrada. Registrar o recorte de relatos no campo oficial e, dentro dele, o recorte com sinal compatível no mesmo ponteiro. Creditar uma vez cada causa por sistema.
- Classificar como falso positivo a expectativa refutada pela execução saudável ou a alegação sobre um campo em que a execução coincide com a saudável. Com expectativa válida e divergência, classificar como atribuição inconclusiva a divergência no observado alegado, a falta de intervenção restauradora ou a restauração por mais de uma intervenção. Preservar a classificação da revisão e contabilizar alegações separadamente das causas.

Os instrumentos rodam em Node.js 24. As versões sintéticas executam em sandbox no módulo `vm`, com limite de tempo e sem acesso a processo, módulos externos, rede ou I/O. Scripts, casos, gabaritos e decisões individuais ficam sob custódia externa. A documentação publica o protocolo, as contagens agregadas e os lacres.
