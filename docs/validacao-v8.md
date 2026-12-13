# Investigação funcional cega · V8

Em 12 de dezembro de 2026, avaliamos a skill em um laboratório local com dados sintéticos. Na reserva, a skill passou de um para dois acertos em três defeitos históricos. Ao incluir os achados adicionais, as duas versões empataram em dez problemas distintos. A amostra ainda é pequena para concluir que o ganho se repete.

## O que mudou

Na retrospectiva de 30 registros de perda, 14 apontavam primeiro para os dados escolhidos e oito para a sequência. Esses registros representam 46 oportunidades em campanhas diferentes. Uma oportunidade perdida só mostra o que faltou verificar. Nem sempre dá para saber o que o agente entendeu ou por que descartou uma hipótese.

1. **Primeira melhoria.** Comparar previsões diferentes, procurar condições combinadas nas fontes autorizadas e verificar o que os testes existentes realmente exercitam. Reconhecer quando dois planos usam a mesma requisição e mudam apenas o modo de escrevê-la.
2. **Segunda melhoria.** Aproximar a pista da definição da operação. Após uma asserção interromper um lote de cálculos, mostrar a entrada pendente e um possível controle verificado da mesma operação. A comparação pendente exige confirmação. Consulte [como escolher o próximo teste](investigacao-adaptativa.md).
3. **Correção técnica posterior.** O localizador deixou de reconhecer nomes como Carrinho.buscar. Uma correção posterior associou métodos ao módulo correspondente. Nos seis catálogos afetados, as pistas passaram de zero para 25 ao todo, contra 15 na versão inicial. Os outros 18 catálogos mantiveram o mesmo resultado da segunda melhoria. Esse ensaio mediu pistas, sem nova investigação cega. Não há comprovação de aumento na descoberta com a correção.

## Desenvolvimento

| Estratégia | Históricos | Inseridos | Adicionais | Distintos | Refutados | Inconclusivos | Tokens | Distintos por milhão |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Prompt simples | 0/2 | 1/1 | 8 | 9 | 0 | 1 | 2.375.357 | 3,79 |
| Skill inicial | 0/2 | 1/1 | 8 | 9 | 0 | 0 | 2.288.844 | 3,93 |
| Melhoria 1 | 0/2 | 1/1 | 6 | 7 | 0 | 0 | 2.154.679 | 3,25 |
| Melhoria 2 | 0/2 | 1/1 | 6 | 7 | 0 | 0 | 2.272.516 | 3,08 |

A primeira melhoria reduziu o consumo de tokens, mas perdeu dois problemas distintos frente à inicial. A segunda melhoria também confirmou sete problemas distintos e perdeu os dois históricos. Frente à primeira melhoria, reduziu as verificações sem resultado de 20 para 10 e o tempo de 10 min 04 s para 8 min 45 s. O consumo aumentou 5,5%. O ganho operacional não se traduziu em mais descobertas nesse conjunto. Os dois pares de comparação reutilizam as sessões do prompt simples e da versão inicial. O cenário sintético participou só do desenvolvimento.

## Reserva inédita por família

| Estratégia | Históricos | Inseridos | Adicionais | Distintos | Refutados | Inconclusivos | Tokens | Distintos por milhão |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Prompt simples | 1/3 | — | 7 | 8 | 0 | 0 | 2.579.726 | 3,10 |
| Skill inicial | 1/3 | — | 9 | 10 | 0 | 0 | 2.931.590 | 3,41 |
| Melhoria 2 | 2/3 | — | 8 | 10 | 0 | 0 | 2.860.209 | 3,50 |

Em exploração aberta, a segunda melhoria encontrou um dos dois alvos. As outras estratégias não encontraram nenhum. Todas as estratégias reproduziram o chamado com sintoma informado. Nenhuma estratégia acusou o defeito corrigido. O controle respondeu por cinco dos dez problemas da segunda melhoria e quatro dos dez da inicial. Fora dele, foram cinco e seis, respectivamente.

As colunas de detecção usam acertos exatos sobre oportunidades com defeito. Adicionais são relatos aceitos fora dos alvos, inclusive contratos da aplicação de teste. Distintos agrupa achados confirmados pelo problema observado e sistema dentro de cada estratégia, sem inferir quantas causas internas existem. A eficiência considera entrada em cache, entrada nova e saída.

## Condições e limites

Foram 24 sessões, 117 experimentos e 234 reexecuções. Cada missão recebeu cinco experimentos, 80 passos e 15 minutos. Investigadores GPT-6.2 Sol High partiram de contextos novos, com a mesma missão, a mesma instalação e os mesmos dados por bloco. O prompt simples iniciou pela missão e teve acesso à ajuda e às sugestões do executor inicial. As versões da skill iniciaram pelo guia fornecido por `orient`. A comparação avalia o conjunto de ferramentas e orientação.

Revisores GPT-6.2 Sol XHigh receberam os relatos lacrados sem o nome da estratégia. Os planos foram repetidos nas instalações afetada e corrigida. O controle testou uma correção de outra família. Um problema adicional comprovado em controle é contado separadamente de um falso alerta.

Manter o uso assistido por QA. A segunda melhoria recuperou um histórico, mas não aumentou o total de problemas distintos na reserva. O resultado não sustenta adoção autônoma nem promoção automática. Faltam os requisitos de escala, gravidade prévia, estabilidade e transferência dos [critérios de excelência](criterios-excelencia.md). A amostra histórica concentra-se em datas e validações. Persistência, concorrência e fluxos visuais precisam de avaliação mais ampla. Cenários, respostas, diagnósticos por caso e evidências permanecem na área local de curadoria, fora do material de investigação.
