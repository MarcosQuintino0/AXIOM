# Detecção demonstrada

A detecção demonstrada responde se um teste detecta a regressão de um achado. Ela não basta com a existência do teste nem com uma execução verde. A decisão está na [ADR 0042](arquitetura/decisoes/0042-deteccao.md). O código fica em `src/modules/automation/diagnostics/detection.ts` e reutiliza o [ciclo de cobertura](ciclo-cobertura.md), o Forensics e o adaptador Playwright.

## Estados

`assessDetection({ ledger, store, delivery })` recebe o mesmo `CoverageLedger` do ciclo, os bytes dos manifestos disponíveis na sessão e a entrega em avaliação.

| Estado         | Motivo                             | Condição |
| -------------- | ---------------------------------- | -------- |
| `suggestion`   | `planned-only`, `no-valid-execution` | Só plano ou nenhuma execução válida. Um teste proposto nunca conta |
| `preventive`   | motivo do ciclo (`missing-contrast`, `divergent-baseline`, `contradictory-delivery`) | Houve execução, mas falta a falha pelo motivo esperado antes e a aprovação com controle depois. Também vale quando o ciclo dá `covered` por outra entrega e a entrega em avaliação foi provada, mas os pares restritos a ela não dão `covered`, por exemplo porque outra execução dela a contradiz ou porque o único par dela usa uma entrega com defeito contraditória |
| `demonstrated` | `detected-before-and-passed-after` | O ciclo dá `covered` e o par vale para a entrega em avaliação |
| `revoked`      | `proof-withdrawn`                  | Os bytes disponíveis demonstram que a retirada desfez a cobertura geral ou o contraste específico da entrega |
| `revoked`      | `delivery-changed`                 | Há cobertura de outra entrega, sem contraste da entrega pedida mesmo ao repor as provas revogadas |

O resultado liga achado (`finding`), regra (`rule`), teste (`test`), asserção (`assertion.effect` e `assertion.control`), produto e entrega. Cada item de `attempts` traz o papel, a versão, a execução (`run`), a tentativa (`repeat`, `retry`), o terminal, o artefato (missão, sessão e SHA-256) e a causa recalculada do trace.

| Causa                    | Significado |
| ------------------------ | ----------- |
| `expected-failure`       | A primeira asserção que falha lê o efeito com o mesmo literal do vínculo |
| `preparation-failure`    | A falha está na linha de base ou no controle lidos antes da ação |
| `wrong-reason`           | A falha está em outra asserção, por exemplo o status HTTP, ou no efeito com outro literal |
| `passed-with-control`    | Passou com linha de base, efeito e controle asseridos, e o controle lido antes do efeito e de novo depois dele |
| `passed-without-control` | Passou sem asserir todas as linhas, como uma spec que só confere o status, ou com o controle fora dessa ordem |
| `not-executed`           | Pulada, interrompida ou sem trace avaliável. Uma falha sem asserção divergente cai aqui, porque o trace não é avaliável |

`accepted` é da prova, não da tentativa. Uma tentativa verde dentro de uma prova recusada aparece com `accepted: false`.

Toda tentativa do caso permanece na lista, inclusive as de prova revogada. Uma nova tentativa verde não apaga a falha anterior. Uma prova `defective` com falha e depois aprovação na mesma versão é contraditória e não conta. Uma nova prova `corrected` verde não remove a prova `defective` que já demonstrou a falha.

A restrição à entrega em avaliação limita só os pares: `verdictOf(checks, { correctedDelivery })`, de `coverage.ts`, forma pares apenas com as provas `corrected` dessa entrega, mas calcula as entregas contraditórias com todas as provas revalidadas. Assim, uma prova `corrected` de outra entrega que passou onde a `defective` falhou, ou que foi recusada com `unexpected-outcome`, continua marcando aquela entrega como contraditória. Sem escopo, `verdictOf` é o mesmo veredito de `resolveCoverage`.

## Relatórios externos

A suíte de QA fica fora do produto e usa só dados sintéticos. Os relatórios viram prova em três passos:

1. Converta o relatório em `ForensicsInput` com `normalizePlaywright(report, expected)`, `normalizeCi(export)` ou `normalizeCypressSample(sample, expected)`.
2. Chame `detectionProof(link, manifest)`. A função aceita como checkpoints só o efeito e o controle do vínculo, com os mesmos literais, e as leituras deles no estágio `api` antes da ação. Ela devolve `{ raw, sha256 }` com os checkpoints `[effect, control]`. Uma asserção com outro literal, um checkpoint fora do vínculo ou um relatório sem efeito e controle são recusados.
3. Registre `{ role, mission, session, sha256 }` em `proofs` e guarde `raw` no acervo da sessão. Chame `assessDetection` com a entrega em avaliação.

No Playwright, cada leitura é um anexo `qa-observation` gravado antes da asserção correspondente. O canal `api` registra o controle e a linha de base antes da ação. O canal `ui` registra o efeito e o controle depois dela. O assunto usa a fonte do critério como alvo e o caminho JSON como campo, por exemplo `["records","REC-1","state"]`. O caso é `JSON.stringify([id, file, title])` da spec. A mesma spec roda na versão com defeito e na corrigida, com a mesma massa sintética. A execução real fica com quem integra a entrega.

### Amostra Cypress

`normalizeCypressSample` lê uma amostra sintética `qa-cypress-sample`, versão 1. Ela não é o formato do reporter do Cypress e não executa o Cypress. A amostra é convertida para o formato do Playwright e passa pelo mesmo adaptador. Os limites são estes:

- Uma spec, um projeto e um teste, com até 10 títulos e até 5 tentativas em ordem. O índice da tentativa é o `retry`.
- Os estados aceitos são `passed`, `failed`, `pending` e `skipped`. `pending` vale como `skipped`.
- Cada tentativa traz até 20 corpos `qa-observation` em base64. Capturas, vídeos e logs são ignorados.
- O caso é `JSON.stringify([títulos unidos por " > ", spec, último título])`. Os códigos de lacuna mantêm o prefixo `playwright-`.

## Testes

`tests/unit/detection-demonstrated.test.ts` usa o laboratório em memória do ciclo e relatórios sintéticos montados no próprio teste:

- detecção demonstrada com o vínculo completo de cada tentativa;
- crédito retirado por mudança de entrega e por revogação, com as tentativas preservadas;
- entrega provada e depois contradita como teste preventivo, não como mudança de entrega;
- par restrito à entrega avaliada cujo lado com defeito é contraditório, por aprovação ou por `unexpected-outcome` em outra prova `corrected`, como teste preventivo, com a contraprova sem a contradição e a de linha de base divergente;
- tentativa verde com o controle fora de ordem como `passed-without-control`;
- plano sem execução como sugestão e spec só de status como teste preventivo;
- falha de preparo, motivo errado, tentativa interrompida e prova ausente;
- tentativa verde depois da falha, na mesma prova e em nova prova corrigida;
- relatório Playwright projetado no vínculo e relatórios recusados;
- amostra Cypress com nova tentativa e formatos fora dos limites.

## Limites

- Os limites do [ciclo de cobertura](ciclo-cobertura.md#limites) continuam valendo, inclusive um efeito e um controle por critério.
- A entrega em avaliação é informada pelo chamador. O módulo não descobre a versão implantada.
- `delivery-changed` compara textos de entrega. O módulo não sabe se a nova entrega mexeu no código coberto.
- `proof-withdrawn` tem precedência sobre a entrega. Se a revogação desfaz um `covered` que valia para outra entrega, o motivo é `proof-withdrawn`, não `delivery-changed`.
- `proof-withdrawn` depende do acervo. A retirada só é reconhecida quando os bytes da prova revogada continuam no `store`. Sem eles, o resultado cai em `preventive` ou `suggestion`, conforme as provas restantes.
- A causa de cada tentativa vem da primeira asserção divergente do trace. Falhas fora das asserções registradas aparecem como `wrong-reason` ou `not-executed`.
- `detectionProof` gera bytes novos. O SHA da prova identifica o manifesto projetado, não o relatório original. Guarde o relatório no acervo se ele precisar ser auditado.
- Não há comando na CLI. O uso é por biblioteca.

A amostra recusa o separador interno ` > ` em cada parte do título para não confundir árvores de testes distintas. Um plano com prova interrompida fica sem execução válida. Consulte a entrega corrigida. Avaliar a própria versão defeituosa pode indicar troca de entrega mesmo quando o motivo mais útil seria a falta de contraste.

A transformação `detectionProof` normaliza os pontos de controle. O hash produzido identifica o manifesto normalizado. Conserve também o arquivo original e o hash de origem para auditoria.
