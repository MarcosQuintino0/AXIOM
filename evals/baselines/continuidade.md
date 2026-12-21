# Consulta de memória após um plano independente

Base `58f3a8ee09bde26bd0abb200b208b5b9e3498418`. A memória já calculava validade e conflitos. Para ligar cada pista ao plano, o operador precisava consultar o acervo e cruzar chaves. O estudo compara formas de apresentar o histórico autorizado em uma tarefa sintética. Nenhum grupo recebe o acervo privado de um produto.

## Controles de seleção

Um autor Sonnet separado produziu quatro conjuntos de 18 notas em três componentes, quatro planos por conjunto e rótulos esperados. Cada plano tem dois caminhos e duas chaves por caminho. Há casos de ausência, retirada, versão antiga, hipótese, conflito, quarentena, vencimento e mudança de dependência. O avaliador construiu a memória sintética e conferiu os vínculos. Os rótulos ficam fora da consulta. Há uma segunda bateria independente com a mesma estrutura para o formato curto.

Compare os bytes UTF-8 de JSON compacto sem quebra final. O controle integral apresenta as 18 notas resumidas com identificador, componente, chave, valor, estado já classificado, entrega e fonte. O filtro simples mantém os componentes do plano. O filtro exato mantém só as combinações de componente e chave do pedido, inclusive as antigas e retiradas, com estado pré-classificado. A consulta recebe o registro detalhado, deriva o estado e devolve pistas atuais com proveniência ou chaves pendentes sem o valor. O texto breve é medido diretamente em UTF-8. A comparação mede volume apresentado, não equivalência de conteúdo nem custo para construir a memória ou manter os rótulos. Uma lista manual que também removesse valores antigos poderia ser menor.

## Controles de escolha e diagnóstico

Uma simulação fechada de quatro entregas tem seis caminhos documentados por entrega. Dois pedidos profissionais independentes sem notas (A e A2), o mesmo pedido com filtro exato de notas rotuladas (B) e com projeção de memória (C) escolhem quatro caminhos e recebem somente suas leituras numéricas. Na primeira entrega não há histórico. A partir da segunda cada entrega recebe notas preparadas para o estudo, sem reaproveitar respostas dos participantes. Todos veem os mesmos caminhos e regras vigentes. Os casos incluem operações repetidas, mudanças legítimas, limites e efeitos financeiros. A tarefa avalia priorização e interpretação de observações fornecidas, sem navegador ou execução de produto.

Duas chamadas novas sem ferramentas por grupo e entrega, uma para escolher, outra para diagnosticar com as leituras escolhidas. Sonnet 5.6, esforço médio solicitado, uma resposta por chamada. Rotação dos quatro grupos por entrega em dois pares simultâneos. O julgamento automático posterior confere selo da resposta, caminho observado, valor esperado e valor recebido. Só um crédito por caso defeituoso. Uma atribuição inválida é falso positivo. Um caminho sem nota vinculada é contado separadamente. Esse indicador não comprova que o defeito era inédito no produto.

[Hipótese de seleção](../experiments/EXP-0033.md) · [Piloto](../experiments/EXP-0034.md) · [Formato curto](../experiments/EXP-0035.md) · [Resultados](../results/continuidade.md)
