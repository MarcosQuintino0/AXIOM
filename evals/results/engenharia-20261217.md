# EXP-0005 · Série e dois processos em Windows

Em 17/12/2026, no SHA limpo `c69580cd1f3c2e9edb872bdb8bee9ce353f6e48a`, rodamos `npm run engineering -- pilot 2 10` conforme o [protocolo](../experiments/EXP-0005.md). Windows 10.0.26300, Ryzen 7 5800H, 16 processadores lógicos disponíveis, Node 24.11.1, lockfile da [referência](../baselines/README.md#engenharia-em-17122026). A é a série e B usa dois processos. O primeiro par BA aqueceu o ambiente. Uma verificação prévia em cópia com alterações não entrou na medição.

| Par | Ordem | Série em ms | Dois em ms | Ganho |
| --- | --- | ---: | ---: | ---: |
| Aquecimento | BA | 4783 | 3221 | 32,7% |
| 1 | AB | 5030 | 3528 | 29,9% |
| 2 | BA | 5064 | 3386 | 33,1% |
| 3 | AB | 5009 | 3369 | 32,7% |
| 4 | BA | 4897 | 3440 | 29,8% |
| 5 | AB | 4850 | 3260 | 32,8% |
| 6 | BA | 4799 | 3252 | 32,2% |
| 7 | AB | 4848 | 3299 | 32,0% |
| 8 | BA | 4974 | 3224 | 35,2% |
| 9 | AB | 4763 | 3287 | 31,0% |
| 10 | BA | 4917 | 3251 | 33,9% |

O ganho mediano dos pares foi 32,48% antes do arredondamento da tabela. As medianas foram 4.906,82 e 3.292,98 ms. O p95 descritivo foi 5.064,11 e 3.528,17 ms. Medimos a fase de execução dos 16 arquivos sem build ou inicialização do comando. Os 208 IDs foram aprovados em todas as 22 execuções. Nenhuma ausência, falha ou desativação. Sem agentes inferindo nos braços.

A meta local de 20% foi atingida nesta amostra. Não houve comparação de custos, cobertura entre braços, defeitos reais, transferência das notas ou suíte integral pareada. A versão do executor recebeu depois ajustes de organização, prazo por par integral e seleção observacional. Os tempos pertencem ao SHA informado. Manter o atalho opcional e a CI integral em série.
