# 2026-12-31-fila-varios-servidores · Mais de um servidor na fila do laboratório

Estado · Aceita · 2026-12-31

## Contexto

A fila conhecia um servidor só, com três vagas e 4 GB fixos no código. Um segundo computador, bem mais forte, ficava parado enquanto as sessões esperavam o primeiro. Uma alternativa era uma fila central que distribuísse os pedidos entre as máquinas. Ela criaria um ponto único de falha e exigiria sincronizar o estado entre computadores.

## Decisão

Cada servidor continua com a própria fila, a própria trava e o próprio vigia, como definido em [fila do laboratório e prefixo reservado](2026-12-25-fila-laboratorio.md). Quem escolhe a máquina é o pedido: ele percorre a lista `servidores` da configuração privada, na ordem de preferência, e depois o computador local. Sem lugar, espera em todas as filas que o comportam e sai das outras quando recebe a vaga.

Os limites de vagas, memória, folga e processador passam a ser de cada servidor. Os valores antigos viram o padrão. O formato com um só `servidor` continua aceito.

Uma medição não troca de máquina por lotação, porque tempos de máquinas diferentes não se comparam. Ela só passa ao próximo servidor se a conexão com o preferido falhar antes de ele responder pela primeira vez. Trava ocupada, Docker com erro ou queda no meio da espera não contam como servidor desligado. Quem repete uma medida fixa a máquina com `--servidor`.

Contêineres presos ao mesmo conjunto de núcleos contam no máximo esses núcleos. O conjunto já é um teto que o Docker aplica, então somar os limites individuais recusaria um uso que nunca passa da vaga.

## Consequências

Um servidor desligado não para as sessões. Um pedido que espera em duas filas pode, por alguns segundos, segurar a frente de uma delas depois de receber a vaga na outra. A saída é feita no mesmo passo, e um pedido sem sinal vence em um minuto.

Uma resposta perdida pode esconder uma vaga já concedida. Por isso o pedido é devolvido, e não só retirado da fila, em todo servidor que possa tê-lo registrado, e `devolver` procura o ID em todas as máquinas.

A ordem de chegada vale dentro de cada servidor, não entre eles. Rever se isso fizer alguém esperar demais ou se a quantidade de máquinas crescer a ponto de pedir um distribuidor.
