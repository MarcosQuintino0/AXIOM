# Referência · Recombinação de trajetórias de uso

O [EXP-0031](../experiments/EXP-0031.md) reutiliza os históricos, as duas versões de cada sistema, os juízes e os créditos lacrados do [EXP-0030](trajetorias-anteriores.md). O instrumento local roda em Node.js 24 e mede ativação retrospectiva em quatro sistemas sintéticos. Os braços abaixo são seletores mecânicos, distintos dos braços com investigação por IA do EXP-0030. [Resultado e lacres](../results/recombinacao-de-trajetorias.md).

## Formação dos planos

| Braço | Episódios candidatos | Ordem de seleção |
| --- | --- | --- |
| A | Originais distintos | Sorteio sem reposição |
| B | Originais distintos e recombinações distintas | Sorteio sem reposição |
| C | Mesmo conjunto de B | Maior novidade estrutural por operação |
| D | Mesmo conjunto de A | Maior novidade estrutural por operação |

O gerador recebe somente as ações dos 60 episódios de cada sistema. Uma recombinação mantém todos os passos anteriores de um episódio e substitui a ação final pela ação final inteira de outro com o mesmo nome de operação e argumentos diferentes. As sequências são deduplicadas por conteúdo JSON, com chaves de objetos ordenadas e ordem de arrays preservada. Os valores vêm do histórico. Resultados, regras, rótulos e créditos ficam fora da seleção.

A e D partem da mesma permutação de originais por semente. B e C mantêm essa ordem relativa ao intercalar os originais e as variantes, sorteando cada grupo na proporção dos candidatos restantes. C e D dividem o número de características ainda inéditas pelo custo do episódio e usam a ordem inicial no desempate. As características são o caminho de operações, os pares consecutivos, a operação com classes de argumentos e o caminho com as classes da ação final. Classes agrupam tipos e valores, por exemplo zero, inteiro positivo ou texto vazio. A pontuação usa a estrutura do episódio, sem bônus para variantes.

Cada episódio custa todas as suas operações. Os seletores escolhem episódios inteiros que cabem na cota e podem deixar saldo ocioso. São 32 sementes fixas, dois limites por sistema (24 e 96) e quatro braços, com 256 planos em cada sistema. Os planos foram lacrados antes de considerar os resultados.

## Reexecução e apuração

1. Verificar o lacre e a grade completa, a pertinência das sequências a cada braço e as cotas. Confrontar o histórico com as ações e os resultados lacrados da versão anterior, inclusive ordem e repetições.
2. Reexecutar cada episódio a partir de seu estado inicial em cada versão. Cobrar preparos e recusas e registrar uma restauração lógica por episódio e versão. Reutilizar o resultado de uma sequência idêntica em todas as consultas do mesmo sistema e manter o custo de cada ocorrência no plano.
3. Conferir as causas na versão investigada em cada passo. O juiz compara a transição com a saudável e verifica a intervenção isolada, mantendo os demais efeitos. Conferir a reprodução literal com o EXP-0030 e verificar que as seis causas dependentes de operação nova ficaram fora dos planos.
4. Registrar o primeiro passo com divergência de resultado ou estado. Para um sinal compatível, exigir mesmo estado anterior, divergência no campo exato reconhecido pelo juiz e valor esperado pela intervenção na versão anterior. Contar um episódio compatível por ocorrência e contar as causas distintas correspondentes. A apuração das ativações continua após o primeiro desvio.
5. Abrir os créditos exatos das entregas válidas do EXP-0030 somente após o replay. Cruzar por sistema as uniões de ativações e de sinais com os créditos de A e da união ABC do estudo anterior.

Históricos, regras, evidências individuais, planos e código experimental ficam em custódia externa. O registro neste repositório publica agregados e preserva a versão do pacote.
