# Verificar a prontidão de um cliente

A [ADR 0045](../arquitetura/decisoes/0045-prontidao.md) se aplica à campanha. O comando de investigação `preflight` continua conferindo os passos de um experimento. O kit de uso não dispara nem cobra sondagens automaticamente.

## Repetir sem IA

Em uma cópia limpa da revisão, com Node 24, execute `npm ci`, `npm run build` e `node --import tsx --test tests/unit/mission-readiness.test.ts`. Os clientes dos testes são simulados. Gere o [perfil de uso](../perfis.md) com `node --import tsx scripts/perfis.ts --perfil uso --saida PASTA_VAZIA` fora do checkout. Nesta forma, o manifesto fica na raiz da saída. Copie o conjunto completo para uma nova pasta de projeto de cada cliente. Preserve o hash do manifesto original e seu source.digest antes de instalar.

## Executar a conferência de engenharia

Importe [checkReadiness](../../scripts/observatory/missions/readiness.ts) com tsx. Passe uma lista de combinações, uma por configuração distinta. Use o caminho real do executável, os arquivos das dependências, o perfil instalado, o custo máximo reservado para uma sonda e uma função de saldo em unidade compatível. Inclua o pacote, o modelo, o esforço e a instalação na identidade de ambiente. Não inclua nomes, caminhos privados, segredos ou um identificador aleatório que mude a cada reinício.

1. Use um arquivo sintético conhecido com SHA-256, área de QA gravável quando necessária e uma verificação real do laboratório local antes do disparo. A checagem examina os caminhos e links do pacote já gerado. Ela não substitui os controles do empacotador.
2. A função de sondagem recebe o caminho do recibo. Passe ao cliente só o caminho e a consulta de versão autorizada. Nunca injete o marcador, o manual ou o resultado no pedido. Retorne a transcrição original e marque `querySucceeded` somente depois de observar a chamada e a saída corretas na sessão. Verifique a leitura no registro da ferramenta. Não confie na autodeclaração nem apenas no código de saída do cliente.
3. Só prossiga em `ready-native`. Forneça uma reserva atômica por meio de `reserve` no mesmo saldo para todas as filas. Implemente `verify` em uma leitura independente do registro de ferramentas, exigindo o marcador na saída de leitura e o resultado da consulta. Não devolva o marcador ao operador. Aplique o prazo no executor. A função não encerra subprocessos. Desconte todas as chamadas iniciadas, inclusive falhas e cache, no [histórico de missões](medicao-operacional.md). Não deduza saldo monetário pelo tempo de resposta. Guarde os registros brutos em área privada e publique apenas resumos revisados.
4. Em `busy`, não inicie outra sonda. Uma trava remanescente exige parar os consumidores e verificar o proprietário em `lock/owner.json`. Se o comprovante do proprietário estiver ausente, mantenha a fila parada até confirmar externamente que não há processo ativo. Somente após confirmar o encerramento, preserve uma cópia e retire a trava órfã, mantendo state.json. Uma tentativa interrompida continua registrada. Em corrupção, restaure uma cópia verificada antes de retomar.
5. Em `blocked` ou `cancelled`, preserve a etapa e a categoria. Não troque de modelo para salvar o par. Erro local corrigido exige nova conferência. Erro do cliente exige evidência de recuperação específica. Após uma falha transitória só há uma repetição curta com saldo e evidência nova. Se ela falhar também, encerre a série. Nunca use uma nova chave para insistir na mesma configuração.

O [controle de fila](../../scripts/observatory/missions/readiness-checkpoint.ts) oferece `admit` e `recordFailure`. A admissão é uma verificação de bloqueio, não substitui exigir a prontidão e o orçamento atuais. Serialize a decisão e o despacho por configuração. Use um identificador estável por efeito em `beginAction`. Confira externamente missão, entrega e resultado antes de chamar `reconcileAction` com o recibo correspondente. O registro local não autentica o recibo, nem autoriza repetir um efeito confirmado.

## Qualificar o uso

A descoberta espontânea, a invocação explícita, a abertura integral da skill e o uso de referências são evidências distintas. Separe leitura de arquivos, ponte, execução nativa e simulação. Em duas condições positivas e duas saudáveis, exija escolha das operações pelo cliente, controle antes e depois, releitura independente, encerramento e retomadas sem efeito adicional. Separe estado do defeito de origem e cobertura da entrega consultada. O [experimento](../../evals/experiments/EXP-0012.md) não altera a estratégia padrão.
