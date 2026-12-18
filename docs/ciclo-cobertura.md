# Ciclo de cobertura

O ciclo responde se um teste comprova a correção de um achado. Ele não aceita apenas a afirmação de que o teste existe. A decisão está na [ADR 0030](arquitetura/decisoes/0030-ciclo-cobertura.md). O código fica em `src/modules/automation/diagnostics/coverage.ts`.

## Vínculo

O `CoverageLedger` registra o seguinte:

- `link.finding`, `link.criterion` e `link.test.spec`: referências `{ source, revision }` ao achado revisado, ao critério e à spec. A revisão da spec precisa ser igual a `scope.testRevision` do manifesto.
- `link.test.caseId`: o caso executado em todas as tentativas esperadas.
- `link.effect`: o efeito de negócio, por exemplo `persistence records/REC-1 state = "absent"`. A linha de base é o mesmo alvo e campo no estágio `api`, lida antes do efeito.
- `link.control`: um registro não relacionado na persistência. A leitura anterior é o mesmo alvo e campo no estágio `api`.
- Nem o efeito nem o controle podem estar no estágio `api`. As quatro linhas (linha de base, efeito, controle anterior e controle posterior) precisam ser assuntos distintos.
- `plan`: opcional. Fica no relatório com `countsAsExecution: false`.
- `proofs`: o papel (`defective` ou `corrected`), a missão, a sessão e o SHA-256 dos bytes de um `ForensicsInput`.
- `revocations`: os SHAs retirados e o motivo.

## Revalidação

`resolveCoverage(ledger, store)` recebe o ledger como dado desconhecido e os bytes dos manifestos disponíveis na sessão. Antes de ler qualquer prova, `requireCoverageLedger` (de `coverage-validation.ts`) valida o formato, os campos obrigatórios, os SHAs em hexadecimal minúsculo e se o efeito e o controle são diferentes. Um ledger inválido gera o erro `Invalid coverage ledger`. Para cada prova, a função:

1. recusa um SHA revogado;
2. confere o SHA dos bytes e valida o manifesto;
3. exige o mesmo escopo, a mesma revisão do critério, a mesma revisão da spec (`scope.testRevision`), o mesmo caso e os mesmos checkpoints (`[effect, control]`);
4. recusa uma tentativa `skipped` (`not-executed`) ou `interrupted` (`interrupted`). Só `failed` e `passed` contam como execução;
5. executa `diagnoseForensics`, exige a reconciliação completa e recalcula as comparações com `evaluateTrace`;
6. exige, em toda tentativa, a massa e as asserções independentes descritas abaixo;
7. julga o papel. Na versão `defective`, a spec falha, o primeiro checkpoint divergente é o efeito e a asserção que falha lê o efeito. Uma falha no status, na linha de base ou no controle é motivo errado. Na versão `corrected`, a spec passa, não há divergência e o controle é asserido antes e depois do efeito.

### Massa equivalente e asserções independentes

Cada tentativa aceita precisa conter, no próprio trace:

- **Linha de base do alvo.** O assunto `{ ...effect.subject, stage: 'api' }` é observado uma única vez e comparado uma única vez com um literal (`expected.kind = 'literal'`). A comparação passa, ocorre antes da leitura do efeito e o literal é diferente de `effect.expected`. Uma comparação com outra observação (`observed`) não é independente.
- **Efeito.** Uma comparação literal com o valor exato de `effect.expected`. Uma expectativa literal diferente não conta, mesmo que a spec falhe no efeito.
- **Controle anterior.** Uma comparação literal de `{ ...control.subject, stage: 'api' }` com `control.expected`, que passa antes do efeito.
- **Controle posterior** (só `corrected`). Uma comparação literal de `control.subject` com `control.expected`, que passa depois do efeito.

Todas as tentativas de uma prova precisam ter o mesmo literal de linha de base. Esse valor aparece em `ProofCheck.baseline` somente nas provas aceitas. O par só fecha a cobertura quando as duas provas têm o mesmo literal de linha de base. Como a comparação passou, o valor observado é igual ao literal nas duas versões.

A matriz de cada prova mostra critério × asserção nas linhas `effect-before`, `effect`, `control-before` e `control-after`. As células são `asserted-match`, `asserted-mismatch`, `observed-only` ou `absent`.

| Veredito           | Motivo | Condição |
| ------------------ | ------ | -------- |
| `covered`          | `detected-before-and-passed-after` | Prova `defective` e prova `corrected` aceitas em entregas diferentes e com a mesma linha de base |
| `not-demonstrated` | `divergent-baseline` | Há provas aceitas em entregas diferentes, mas nenhum par tem a mesma linha de base |
| `not-demonstrated` | `missing-contrast` | Houve execução (`failed` ou `passed`), mas falta o contraste entre entregas. Isso inclui duas provas aceitas na mesma entrega |
| `unknown`          | `no-valid-execution` | Nenhuma execução válida: só plano, prova ausente, revogada, alterada, incompleta, pulada ou interrompida |

### Formato esperado do laboratório

O trace de cada tentativa registra, nesta ordem, com comparações literais:

1. `api records/REC-2 state` comparado a `"active"` (controle anterior);
2. `api records/REC-1 state` comparado ao valor inicial, por exemplo `"active"` (linha de base, diferente do efeito esperado);
3. a ação, por exemplo `api records/REC-1 httpStatus` comparado a `200`;
4. `persistence records/REC-1 state` comparado a `"absent"` (efeito);
5. `persistence records/REC-2 state` comparado a `"active"` (controle posterior).

O runner para na primeira falha e o terminal `failed` aponta essa comparação. As duas versões partem da mesma massa. Os checkpoints do manifesto continuam `[effect, control]`. A linha de base e o controle anterior são observações comuns do trace e não alteram o contrato do Forensics.

## Demonstração

O laboratório sintético em memória fica em `tests/support/coverage-fixtures.ts`. A versão defeituosa responde HTTP 200 sem excluir `REC-1`. `REC-2` serve de controle. Cada manifesto gerado passa por `requireForensicsInput`.

`tests/unit/coverage-cycle.test.ts` cobre o ciclo, a revalidação pelo SHA e o contrato do ledger:

- A spec `status-only` passa na versão defeituosa. O efeito e a linha de base aparecem só como `observed-only`, e o veredito é `not-demonstrated`.
- A spec `persistence` falha no efeito na versão defeituosa e passa na corrigida com o controle asserido. O veredito é `covered`.
- A nova sessão é simulada no mesmo processo. O teste relê os manifestos e o ledger de uma pasta temporária, valida o ledger e revalida tudo pelo SHA. Uma prova revogada ou apagada deixa de sustentar a cobertura.
- Provas puladas ou interrompidas, provas de outra revisão de spec e duas provas aceitas na mesma entrega não demonstram cobertura.
- Um ledger com efeito ou controle no estágio `api`, ou com linhas que colidem, é recusado.

`tests/unit/coverage-evidence.test.ts` cobre as regras de evidência:

- Positivo: a mesma linha de base `"active"` nas duas versões gera `covered`, e o Forensics continua apontando a divergência no efeito.
- Linha de base ausente, só observada ou igual ao efeito esperado: prova recusada.
- Massa divergente (`"active"` × `"archived"`): as duas provas são aceitas, mas o veredito é `not-demonstrated` com `divergent-baseline`.
- Falha pelo motivo errado na versão defeituosa (status 500, controle anterior divergente ou linha de base divergente): prova recusada.
- Expectativa literal errada no efeito, controle posterior ausente, ordem invertida (controle anterior ou linha de base depois do efeito) e comparação com outra observação: prova recusada.

## Limites

- A revogação depende do ledger fornecido. O módulo não autentica quem revogou. A revogação identifica os bytes originais. Se a mesma execução for reserializada com outro hash, cabe ao acervo manter a retirada de todas as representações.
- O vínculo com a spec é feito pela revisão (`scope.testRevision`). O `ForensicsInput` não traz a origem da spec, então `link.test.spec.source` não é conferido. Duas specs com a mesma revisão no mesmo escopo não se distinguem.
- `link.finding`, `pointer.mission` e `pointer.session` só têm o formato validado. Eles são repassados ao resultado sem conferência com o acervo de missões. O módulo não recupera a missão autorizada nem gera o relatório para o QA pedido no critério 05.3.
- `covered` exige entregas com textos diferentes. O módulo não garante que a versão defeituosa seja anterior à corrigida.
- A massa equivalente é comprovada apenas para o alvo do efeito (linha de base literal igual nas duas versões) e para o controle (literal igual a `control.expected`). Outros registros da massa não são conferidos.
- A ordem é conferida em relação à leitura do efeito. O trace não identifica a ação, então uma linha de base asserida depois da ação e antes do efeito é aceita.
- A linha de base vem do próprio trace. O módulo não confere se o laboratório foi realmente semeado com aquele valor.
- O [teste de integração](../tests/integration/coverage-ci.test.ts) usa o importador de CI, o Test Doctor e o mapa. O cenário lê as duas provas aceitas e o parecer do Test Doctor. Outra missão recupera a referência de um catálogo sintético permitido pelo chamador e monta um resumo para o QA. A retirada da prova elimina a execução verificada da projeção de laboratório. A comparação revisada continua no catálogo. A biblioteca não altera o mapa automaticamente.
- O módulo aceita um efeito e um controle por critério.
- Ainda não há comando na CLI. O uso é por biblioteca.

Quando uma prova do par é revogada e a outra permanece válida, o resultado é `not-demonstrated`. A matriz mostra a primeira tentativa. A decisão confere todas e exige expectativas literais independentes para a linha de base, o efeito e o controle.

Uma contradição em qualquer lado invalida o par. A entrega fica contestada se tiver provas aceitas nos dois papéis ou uma execução com resultado inesperado (`unexpected-outcome`). Por precaução, isso inclui uma execução com asserções insuficientes. Se todos os pares com massa equivalente dependem de entregas contestadas, o resultado é `not-demonstrated` com motivo `contradictory-delivery`. Outro par completo sem contradição continua válido. Uma prova revogada deixa de participar da decisão.
