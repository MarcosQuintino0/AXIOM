# Cenários do dia a dia

## Escolher as APIs

Não teste tudo. Dê de 0 a 3 pontos a cada endpoint em cinco critérios e escolha de 6 a 10:

| Critério    | Pergunta                                             |
| ----------- | ---------------------------------------------------- |
| Uso         | Com que frequência é chamado na vida real?           |
| Negócio     | O quanto a lentidão atrapalha uma tarefa importante? |
| Crescimento | Piora quando os dados aumentam?                      |
| Suspeita    | Há indício no código ou em relatórios?               |
| Novidade    | Cobre um tipo de problema que as outras não cobrem?  |

A novidade evita escolher cinco listagens parecidas. Inclua sempre uma API que pareça saudável, como controle: se ela também "melhorar", a medição está com defeito. Depois dos testes individuais, rode uma jornada mista com o uso normal. Mostre a lista e as pontuações ao usuário antes de medir.

## Situações

| Situação real                           | Teste                            | Sinal procurado                      |
| --------------------------------------- | -------------------------------- | ------------------------------------ |
| Uso normal                              | Carga constante                  | Tempo e erros dentro da meta         |
| Todos entram juntos                     | Pico em poucos segundos          | Fila e tempo de recuperação          |
| Fechamento do mês                       | Relatório pesado com uso normal  | Uma função deixando as outras lentas |
| Cliente grande                          | Mesma API com volumes crescentes | Tempo que cresce com a massa         |
| Um cliente enorme entre vários pequenos | Dados desiguais por cliente      | Plano bom para um e ruim para outro  |
| Página muito distante                   | Paginação profunda               | Banco lendo e descartando linhas     |
| Filtros e ordenação incomuns            | Variação de parâmetros           | Filtro sem índice adequado           |
| Pedido com muitos itens                 | Payload crescente                | Uma consulta por item                |
| Produto em promoção                     | Todos alterando o mesmo registro | Espera por trava ou deadlock         |
| Clique duplo ou nova tentativa          | Requisição repetida              | Trabalho ou registro duplicado       |
| Sistema recém-publicado                 | Primeiras requisições            | Aquecimento e cache vazio            |
| Fornecedor lento ou fora do ar          | Simulador com atraso e erro      | Threads e conexões presas            |
| Importação no expediente                | Escrita em lote com leitura      | Travas e queda na leitura            |
| Sistema ligado há dias                  | Carga moderada por horas         | Memória que cresce sem voltar        |
| Exportação grande                       | Resposta com muitas linhas       | Memória e serialização               |
| Mais usuários a cada mês                | Carga em degraus                 | Ponto em que o tempo dispara         |

A primeira versão cobre uso normal, volume, variação de parâmetros, tamanho do pedido, concorrência no mesmo registro e capacidade. Nem toda API recebe todos os cenários.
