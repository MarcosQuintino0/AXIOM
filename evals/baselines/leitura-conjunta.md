# Referência de leitura conjunta

22/12/2026 · Windows, Node 24.11.1, base 5137e4c. Cliente local de medição MCP por entrada e saída padrão. Mesma máquina e arquivos sintéticos. Cada processo recebe uma pasta de missão separada.

- A versão de referência recebe `orient` e quatro chamadas de `read`, uma para cada manual.
- A candidata recebe `orient` e uma chamada de `read` com o primeiro manual e a lista `also` para os outros três.

Cada par abre dois processos. O primeiro percurso de cada um inclui partida, inicialização MCP, obtenção do catálogo e consultas. Os dez seguintes usam a conexão já aberta. Alternar a ordem dentro do par e entre pares. Medir até decodificar os textos. Excluir escrita da massa e validação de equivalência. Em cada percurso, substituir os quatro conteúdos por versões novas antes da medição e exigir os textos numerados esperados calculados independentemente. Os documentos têm 15, 18, 21 e 24 linhas.

Calcular a mediana pela média dos dois valores centrais e o p95 pelo posto superior. Incluir as gravações da sessão e seus eventos. Os registros crescem em ritmos diferentes. A primeira operação do processo não garante disco sem cache. Não extrapolar para latência de rede, preço de IA ou descoberta de defeitos.
