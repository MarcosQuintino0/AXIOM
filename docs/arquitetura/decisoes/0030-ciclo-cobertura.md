# 0030 · Ciclo de cobertura revalidado por SHA

Estado · Proposta · 2026-12-18

## Contexto

Um achado revisado passa por investigação, automação e reteste, muitas vezes em sessões diferentes. Um registro textual de que existe cobertura pode sobreviver à evidência que o sustentava. Uma spec que só confere HTTP 200 também parece cobrir uma exclusão que não remove o registro.

## Decisão

O [ciclo de cobertura](../../ciclo-cobertura.md) liga achado, critério, spec e caso por referências ao original. Cada prova é um ponteiro de missão e sessão para o SHA-256 de um manifesto `ForensicsInput`. A sessão que consulta fornece os bytes. `resolveCoverage` recebe o ledger como dado desconhecido e o valida antes de ler qualquer prova. Depois confere o SHA, valida o manifesto e executa o Forensics existente. Por fim, recalcula as asserções pelas comparações do trace. O ledger não guarda veredito.

A cobertura é `covered` apenas com duas provas aceitas em entregas diferentes e com a mesma linha de base. Toda prova aceita assere, com literal independente e antes da leitura do efeito, o alvo do efeito no estágio `api` (linha de base, observada e asserida uma vez, com valor diferente do esperado) e o controle no estágio `api`. Na versão defeituosa, o efeito diverge primeiro e a spec falha nessa asserção. Falhar no status, na linha de base ou no controle é motivo errado. Na versão corrigida, a spec passa e assere o efeito e, depois dele, o controle. Provas aceitas em entregas diferentes com linhas de base distintas resultam em `not-demonstrated` com `divergent-baseline`. Efeito e controle fora do estágio `api` e quatro linhas distintas passam a ser exigências do ledger. Só os terminais `failed` e `passed` contam como execução. Uma prova revogada, indisponível, alterada, incompleta, pulada, interrompida ou de outra revisão de spec nunca conta. Um plano nunca conta como execução. Sem execução válida, o veredito é `unknown`. Com execução sem contraste, o veredito é `not-demonstrated`, inclusive com duas provas aceitas na mesma entrega.

## Consequências

A mudança adiciona uma API de biblioteca sem alterar a CLI nem os contratos de `types.ts` e do Forensics (MINOR). A linha de base e o controle anterior são observações comuns do trace, fora dos checkpoints. A revogação depende do ledger que a sessão recebe. O módulo não autentica quem revogou. O [teste de integração](../../../tests/integration/coverage-ci.test.ts) combina a entrada de CI, o Test Doctor e uma projeção do mapa. A aplicação que usa a biblioteca continua responsável pela montagem do relatório. A spec é identificada apenas pela revisão, porque o manifesto não traz a origem. O achado, a missão e a sessão têm só o formato validado. A ordem entre as entregas não é conferida. A equivalência da massa é comprovada apenas para o alvo e o controle, pelo próprio trace, e a ordem é relativa à leitura do efeito, não à ação. Reavaliar quando houver mais de um efeito ou controle por critério.

Uma contradição em qualquer lado invalida o par. A entrega fica contestada se tiver provas aceitas nos dois papéis ou uma execução com resultado inesperado (`unexpected-outcome`). Por precaução, isso inclui uma execução com asserções insuficientes. Se todos os pares com massa equivalente dependem de entregas contestadas, o resultado é `not-demonstrated` com motivo `contradictory-delivery`. Outro par completo sem contradição continua válido. Uma prova revogada deixa de participar da decisão.
