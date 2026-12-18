# Ciclo de cobertura

O ciclo responde se um teste comprova a correção de um achado. Ele não aceita apenas a afirmação de que o teste existe. A decisão está na [ADR 0030](arquitetura/decisoes/0030-ciclo-cobertura.md). O código fica em `src/modules/automation/diagnostics/coverage.ts`.

## Vínculo

O `CoverageLedger` registra o seguinte:

- `link.finding`, `link.criterion` e `link.test.spec`: referências `{ source, revision }` ao achado revisado, ao critério e à spec. A revisão da spec precisa ser igual a `scope.testRevision` do manifesto.
- `link.test.caseId`: o caso executado em todas as tentativas esperadas.
- `link.effect`: o efeito de negócio, por exemplo `persistence records/REC-1 exists = false`.
- `link.control`: um registro não relacionado na persistência. A leitura anterior é o mesmo alvo e campo no estágio `api`.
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
6. julga o papel. Na versão `defective`, a spec falha, o primeiro checkpoint divergente é o efeito e a asserção que falha lê o efeito. Na versão `corrected`, a spec passa, não há divergência e o controle é asserido antes e depois da ação.

A matriz de cada prova mostra critério × asserção nas linhas `effect`, `control-before` e `control-after`. As células são `asserted-match`, `asserted-mismatch`, `observed-only` ou `absent`.

| Veredito           | Condição                                                    |
| ------------------ | ----------------------------------------------------------- |
| `covered`          | Prova `defective` e prova `corrected` aceitas em entregas diferentes |
| `not-demonstrated` | Houve execução (`failed` ou `passed`), mas falta o contraste entre entregas. Isso inclui duas provas aceitas na mesma entrega |
| `unknown`          | Nenhuma execução válida: só plano, prova ausente, revogada, alterada, incompleta, pulada ou interrompida |

## Demonstração

O arquivo `tests/unit/coverage-cycle.test.ts` monta um laboratório sintético em memória. A versão defeituosa responde HTTP 200 sem excluir `REC-1`. `REC-2` serve de controle. A demonstração mostra o seguinte:

- A spec `status-only` passa na versão defeituosa. O efeito aparece só como `observed-only`, e o veredito é `not-demonstrated`.
- A spec `persistence` falha no efeito na versão defeituosa e passa na corrigida com o controle asserido. O veredito é `covered`.
- A nova sessão é simulada no mesmo processo. O teste relê os manifestos e o ledger de uma pasta temporária, valida o ledger e revalida tudo pelo SHA. Uma prova revogada ou apagada deixa de sustentar a cobertura.
- Provas puladas ou interrompidas, provas de outra revisão de spec e duas provas aceitas na mesma entrega não demonstram cobertura.

## Limites

- A revogação depende do ledger fornecido. O módulo não autentica quem revogou.
- O vínculo com a spec é feito pela revisão (`scope.testRevision`). O `ForensicsInput` não traz a origem da spec, então `link.test.spec.source` não é conferido. Duas specs com a mesma revisão no mesmo escopo não se distinguem.
- `link.finding`, `pointer.mission` e `pointer.session` só têm o formato validado. Eles são repassados ao resultado sem conferência com o acervo de missões. O módulo não recupera a missão autorizada nem gera o relatório para o QA pedido no critério 05.3.
- `covered` exige apenas entregas com textos diferentes. O módulo não garante que a versão defeituosa seja anterior à corrigida nem que as duas execuções usaram massa equivalente.
- O Test Doctor e o mapa de cobertura não são chamados diretamente. O reaproveitamento é parcial, por meio do Forensics e das mesmas comparações (critério 05.1).
- O módulo aceita um efeito e um controle por critério.
- A entrada de CI (`normalizeCi`, de `./ci.js`) ainda não está ligada. Isso fica para um teste de integração posterior.
- Ainda não há comando na CLI. O uso é por biblioteca.

Quando uma prova do par é revogada e a outra permanece válida, o resultado é `not-demonstrated`. A matriz mostra a primeira tentativa. A decisão confere todas e exige expectativas literais independentes para o efeito e o controle.
