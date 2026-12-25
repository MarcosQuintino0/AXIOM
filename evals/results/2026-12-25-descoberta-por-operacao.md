# Descoberta por operação e prova de observação

[Protocolo](../experiments/2026-12-25-descoberta-por-operacao.md) · [Referência e fontes públicas](../baselines/2026-12-25-descoberta-por-operacao.md)

## V33 · Cobertura e esforço de configuração

Uma concessão por sistema cobriu os campos que antes exigiam nove
vínculos individuais. O cadastro das regras, sua aprovação e o mapa
da entrega continuam necessários. A tabela mostra quantas exclusões
indevidas foram detectadas antes de comparar. Cada uma mascara uma
mudança diferente em uma folha da resposta.

| Forma de resposta | V32 com um campo por operação | V32 com todos os vínculos | V33 por operação | Controles aceitos pela V33 |
| --- | ---: | ---: | ---: | ---: |
| Stripe | 3/9 | 9/9 | 9/9 | 9/9 |
| GitHub | 3/9 | 9/9 | 9/9 | 9/9 |
| JSONPlaceholder | 3/9 | 9/9 | 9/9 | 9/9 |
| PokeAPI | 3/9 | 9/9 | 9/9 | 9/9 |
| Amostra inicial | 12/36 | 36/36 | 36/36 | 36/36 |
| Transferência posterior, dados geográficos | 3/9 | 9/9 | 9/9 | 9/9 |

O comparador sem proteção aceitou as 45 mudanças quando mascaradas e
expôs todas sem a exclusão indevida. O braço completo da V32 executou
cada vínculo separadamente e considerou qualquer veto. Nenhuma perda
por campo contra esse braço. As 12 operações iniciais e as três novas
ficaram integralmente cobertas no recorte. O braço com um campo por
operação não cobriu integralmente nenhuma. Para os 15 casos, passar de
45 vínculos individuais a cinco concessões de operação reduz em 88,9%
a quantidade de vínculos para essa cobertura. O ganho depende do número
de regras por operação. Não medimos tempo de trabalho de uma pessoa.

## V34 · Revisar somente as exclusões em conflito

A sugestão de posições localizou a exclusão indevida nas 45 configurações
com um vizinho legítimo. Para medir o efeito em operadores, usamos só a
amostra inicial, com configurações novas que misturavam zero, uma ou duas
exclusões indevidas e um vizinho legítimo. No controle entregamos a
decisão da conferência. Na candidata, também a lista de posições gerada
pelo produto. Ambos podiam consultar os mesmos critérios autorizados
pelo mapa. O pedido e o limite de uma correção foram iguais. O executor
não recebeu o gabarito. A sugestão é a intervenção, não um rótulo do
avaliador. O corretor revalidou a escolha e comparou a lista final com
a referência sem receber o nome do braço.

| Duas rodadas de 12 pares com ordem invertida | Sem sugestão | Com sugestão |
| --- | ---: | ---: |
| Configuração exata | 24/24 | 24/24 |
| Consultas solicitadas | 24 | 24 |
| Entregas inválidas | 0 | 0 |
| Custo dos operadores em dólares | 0,2244 | 0,2471 |

Nenhuma recuperação ou perda individual. O piloto não demonstra
vantagem de decisão ou economia para o agente. A sugestão fica opcional
para localizar posições. Não alterar exclusões automaticamente.

## V35 · Verificar o que as respostas realmente mostraram

Omissões bilaterais eram indistinguíveis de uma comparação completa.
A verificação marcou como inconclusivos 36/36 pares na amostra inicial
e 9/9 adicionais. Preservou 45/45 divergências de um lado e aceitou
15/15 controles com ruído no vizinho. A medição usa as requisições
vinculadas pela CLI e as funções reais de comparação e observação.
As omissões e as alterações da V33 usam os mesmos campos. Não somar
as duas contagens como se fossem defeitos independentes.

No quinto conjunto, o gerador tentou retirar uma posição de lista
com `delete`. O JSON resultante contém `null`, que conta como valor
presente. A primeira prova adicional parou no terceiro campo. Mantivemos
a amostra e o código de observação. Corrigimos o ensaio para conferir
a presença do valor nulo e testar a lista vazia separadamente. Os
nove campos passaram na repetição.

A prova rápida pela CLI iniciou servidores HTTP locais temporários,
com respostas de Docker e banco simuladas. Verificou a falta de uma
chave no segundo elemento de uma lista em ambos os lados, a mudança
apenas na candidata, um par completo e o bloqueio de reutilização do
identificador. Os testes também recusam rodadas preexistentes de um
braço ou de estabilidade. Não houve carga em serviços de terceiros.

## V36 · Custo com muitos campos

A revisão encontrou reconstrução de índices para cada critério. A
candidata prepara os índices apenas na consulta em curso. A tabela
mostra a mediana em milissegundos da sugestão pela CLI, após uma
execução de aquecimento e sete medições por braço com ordem alternada.
A referência é a própria V33 antes da reutilização dos índices.

| Critérios | Antes 1 | Depois 1 | Antes 2 | Depois 2 |
| --- | ---: | ---: | ---: | ---: |
| 10 | 42,0 | 42,3 | 42,5 | 41,6 |
| 100 | 66,6 | 58,5 | 60,9 | 54,8 |
| 500 | 189,8 | 91,7 | 188,3 | 96,9 |

Com 500 critérios, redução de 51,7% e 48,5% nas medianas, sem perda
nos controles. Com dez, não há ganho consistente. Não extrapolar esses
tempos para a latência da API do usuário.

## Limites e custos

Claude CLI Opus 5.6 medium. US$ 6,6486 reportados em 102 chamadas,
incluindo cinco de desenvolvimento, uma de discussão e 96 chamadas
para 48 missões de operadores com uma consulta cada. Foram 2.974.354
tokens, incluindo cache. Sem medição financeira dos demais revisores.
Uma administração, tarefas de desenvolvimento, sem reserva cega,
serviços de clientes ou campanhas de segurança.

A cobertura alcança apenas regras estruturadas visíveis na concessão.
Campos nunca cadastrados, regras só em texto, rotas parametrizadas e
variantes de projeção requerem trabalho adicional. As fontes públicas
fornecem as formas dos dados. Regras e rotas foram preparadas para o
experimento. Não é uma validação das APIs publicadas nem uma prova de
funcionamento universal.
