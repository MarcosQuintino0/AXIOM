# 0055 · Consulta sequencial e intenção de busca

Estado · Aceita · 2026-12-22

## Contexto

A [consulta literal](0053-consulta-literal.md) abre um processo por lote mesmo quando o cliente interativo usa a mesma missão. O carregamento inclui comandos sem relação com a consulta. O [roteamento por produto](0027-capacidades-produto.md) pode preparar apenas o plano quando o pedido também exige procurar regressões.

## Decisão

Carregar os módulos especializados quando o comando é chamado. Na CLI, reservar a combinação exata `context --batch --stdin`, antes inválida como nome de lista. O processo do cliente escreve uma requisição JSON por linha e recebe um resultado por linha. Um pedido contém o caminho relativo da lista ou o próprio objeto de termos. O limite de 4.096 bytes se aplica à linha antes da decodificação, sem o delimitador. Aceitar até mil pedidos. Encerrar no fim da entrada, no excesso de pedidos ou em falha de transporte. Nenhum serviço em rede. A API `main` continua oferecendo chamadas avulsas.

Cada consulta válida abre de novo a missão, adquire a trava, confere permissões, lê fontes e contabiliza a tentativa como `context`. Só se conserva o processo. Validar as chaves pelo mesmo contrato da opção de arquivo. Erros públicos conhecidos podem orientar o cliente. Outros erros ficam sem detalhes para evitar revelar caminhos ou fragmentos privados.

A leitura antecipa até oito fontes declaradas por vez, preservando a validação individual, a proteção integral do arquivo e a ordem de atribuição de linhas e lacunas. Ao atingir o limite de saída, aguardar as leituras iniciadas antes de liberar a sessão. Uma fonte antecipada não examinada não gera lacuna adicional. O teto de 80 fontes continua valendo.

Na entrada por produto, reconhecer o pedido direto de procurar regressões como investigação, preservando a seleção de planejamento e impacto. Para essa busca, descrever testes já executados não solicita execução. Exigir uma ordem de execução em oração própria. As autorizações e a validação da missão continuam obrigatórias.

## Consequências

Impacto MINOR pela nova opção local, com correção de roteamento. Processos curtos continuam pagando inicialização. Integrações devem aguardar a resposta de cada pedido, fechar a entrada e conferir código de saída e lacunas. O fluxo mantém o custo de disco e pode ler antecipadamente fontes autorizadas que acabem fora da saída. A [avaliação](../../../evals/results/fluxo-investigacao.md) separa esses custos da descoberta. Rever a escolha se houver alteração de ordem, exposição, perda de evidência ou regressão de tempo. É possível voltar a consultas avulsas sem migração de estado.
