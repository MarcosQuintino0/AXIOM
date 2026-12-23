# Coordenação da automação funcional de API

O comando `qa automation api workflow diario.json` avalia um diário JSON e indica a próxima ação, os responsáveis e as pendências. Use uma missão de laboratório local autorizado, operações restritas e dados sintéticos. A saída serve ao coordenador da missão. O catálogo de cobertura e o gate de entrega seguem seus próprios contratos.

## Iniciar

Salve a missão em uma área de QA. Escolha identificadores distintos para A (planejamento), B (crítica), C (autoria e execução), D (revisão), QA (decisão de negócio e recuperação) e um terceiro parecer opcional. O coordenador deve confirmar a autorização e o isolamento dos agentes, e encaminhar somente os insumos permitidos a cada um.

```json
{
  "schemaVersion": 1,
  "mission": {
    "id": "pedidos",
    "objective": "Validar cancelamento e devolução da reserva",
    "environment": "qa-local-sintetico",
    "operations": ["cancelOrder"],
    "sources": [
      {"id":"regra-7","kind":"approved_rule","reference":"PED-7@2"},
      {"id":"medicao-1","kind":"measurement","reference":"evidencias/estoque.json"}
    ],
    "actors": {
      "planner":"agente-a",
      "critic":"agente-b",
      "author":"agente-c",
      "reviewer":"agente-d",
      "owner":"qa-responsavel",
      "adjudicator":"agente-e"
    },
    "startedAt": "2026-12-16T12:00:00.000Z",
    "budget": {
      "maxEvents":30,
      "maxWorkUnits":80,
      "maxElapsedMs":3600000,
      "maxReturnsPerStageItem":2
    }
  },
  "events": []
}
```

Com o diário vazio, a ação é `collect_analyses`. Entregue o objetivo, as fontes e a fotografia do mapa aos dois agentes em contextos isolados. O painel omite o conteúdo da análise inicial enquanto falta a análise par. O próprio diário precisa permanecer com o coordenador até as duas submissões. Os identificadores são declarações sobre a origem, com conferência de isolamento sob responsabilidade do coordenador.

## Conferir a passagem entre agentes

Na primeira consulta ao vivo, rode `qa automation api workflow fluxo.json --now`. O coordenador arquiva uma cópia exata do diário de entrada, preenchendo somente `asOf` com o valor de `observedAt` devolvido. Repita em cada passagem com outro nome de arquivo, preservando o anterior. A saída da CLI é um resumo e pode omitir uma análise ainda isolada. Guarde o diário e o resumo separadamente.

Receba a nova versão em outro arquivo. Antes de continuar, use `qa automation api workflow novo.json --previous anterior.json --now`. A CLI compara missão, orçamento e todos os eventos anteriores em ordem. Uma alteração retroativa, exclusão ou evento anterior ao último instante observado impede a passagem. Confira `continuity.appended` e o autor de cada ação nova. Os dois arquivos precisam ser confiáveis. A comparação não autentica agentes. Se o agente ainda está na primeira análise, envie somente as fontes e o objetivo autorizados.

Use `--now` ao trabalhar ao vivo para incluir o tempo decorrido até a consulta. Com `--previous` e `--now`, a falta de `asOf` no arquivo anterior impede a passagem. Sem `--now` a reprodução histórica compara até `asOf` ou, na ausência dele, somente até o último evento ou o início da missão. Preserve as consultas e versões em uma área de QA separada. A CLI lê os arquivos sem gravar o histórico. Uma retomada técnica exige evidência de encerramento e reconciliação de dados. Uma decisão de regra exige a autoridade de negócio aplicável.

## Registrar ações

Cada evento carrega `id` único, `missionId` idêntico ao da missão, `at` UTC no formato mostrado, `actor`, `units` inteiras e `type`. Acrescente eventos em ordem e preserve o arquivo anterior ou seu histórico de versões. Ao pausar ou retomar, registre o motivo e use o mesmo diário.

| Evento | Papel | Campos da ação |
| --- | --- | --- |
| `analysis` | A ou B | `context` distinto, `candidates` com condições e efeitos |
| `reconcile` | A | `revision` iniciando em 1, `reason`, `cases`, `addresses` com IDs das críticas a responder, vazio no plano inicial |
| `plan_review` | B | `caseId`, `caseRevision`, `verdict`: `approve` com `rationale`, `expected` e `basis` para automação. `revise` ou `rule_conflict` usam `issue` |
| `start_attempt` | C | `caseId`, `caseRevision`, `attemptId` novo, `specRef`, `specRevision` |
| `record_attempt` | C | `attemptId`, `outcome`: `recorded` ou `interrupted`, `evidence` única por tentativa |
| `proof_review` | D | `attemptId`, `verdict`: `accept` com `rationale` e `evidence`. `implementation`, `omission`, `product` ou `technical` usam `issue` |
| `resolve` | QA ou terceiro | `caseId`, `issueId` igual ao ID do evento que abriu a crítica, `disposition`: `reopen` ou `defer`, `reason` e `evidence`. Conflito de regra exige `ruling` do QA com `expected` e `ruleRevision` |
| `pause` ou `resume` | QA | `reason` |

Uma crítica tem `key` estável, `detail`, `evidence` e `closeWhen`. Use a mesma chave para a mesma crítica quando a revisão seguinte constatar que ela persiste. A decisão de um terceiro ou do QA indica o próximo trabalho. As revisões de B e D continuam exigidas nas respectivas etapas.

### Caso e fonte de verdade

Cada candidato tem `id`, `operationId`, `effectId`, `condition`, `risk` (`high`, `medium`, `low`), `evidence`, `fault`, `sourceRefs` e `expected` opcional. A missão declara cada fonte como `approved_rule`, `inference`, `implementation` ou `measurement`. Use a regra como base e a medição para contextualizar a evidência.

O plano registra cada candidato em um único caso e dá motivo às fusões e disposições. O motor exige a mesma operação e o mesmo efeito para fusões e preserva o maior risco atribuído pelos analistas. A equivalência de condições requer avaliação de B. Se ambas as análises estiverem vazias, registre a lacuna com uma decisão de esclarecimento ou bloqueio.

Exemplo de cenário dentro de `cases` no evento de reconciliação:

```json
{
  "id":"P02",
  "operationId":"cancelOrder",
  "effectId":"devolver-reserva",
  "condition":"Estoque 9 com uma unidade reservada para o pedido",
  "risk":"high",
  "evidence":"GET independente do estoque após dois POSTs para o mesmo pedido",
  "fault":"O cancelamento repetido pode devolver a unidade duas vezes",
  "sourceRefs":["regra-7","medicao-1"],
  "expected":"Estoque final 10",
  "candidateIds":["a-01","b-07"],
  "decision":"automate",
  "reason":"Exercita a devolução única e detecta excesso de estoque",
  "criterion":{"id":"C4","revision":"3"},
  "ruleRevision":"2",
  "basis":"regra-7"
}
```

As decisões são `automate` (automatizar), `clarify` (esclarecer), `investigate` (investigar), `blocked` (bloquear), `manual` e `skip` (dispensar). Para automatizar, informe critério, revisão da regra e base aprovada; B confirma o mesmo esperado e a mesma base e registra como calculou ou verificou o resultado. Se a análise de B divergir sobre um candidato reconciliado, registre o conflito. O QA fornece o novo esperado e sua evidência. A usa o ID desse evento em `basis` e `sourceRefs` na próxima revisão; B revê o valor. No caso de pedido cancelado, se a versão atual continuar em 9, o esperado continua em 10 até uma decisão de regra documentada.

## Ficha de autoria para C

Com o plano congelado, gere a ficha e entregue a C com as fontes citadas. C escreve a suíte pelo [guia de autoria](automacao-api-autoria.md).

```powershell
qa automation api brief diario.json P02
```

Os IDs são opcionais. A ficha é determinística e traz os casos aprovados e prontos para autoria.

- `missionId`, `objective`, `environment` e `plan` com `revision`, `file` e `sha256`. O `sha256` identifica o arquivo do diário lido e muda a cada evento. Para saber se o plano mudou, compare `plan.revision` e a `revision` de cada caso.
- `cases` com IDs, revisões, eventos de plano e revisão, operação, efeito, critério, condição, esperado aprovado, risco, falha plausível, evidência, regra, fontes citadas e crítica aberta de D em `correction`. Se o QA ou o terceiro reabriu o caso, `correction.resolution` traz `eventId`, `actor`, `at`, `reason` e `evidence` dessa decisão. C corrige a prova conforme a crítica e a decisão.
- `pending` com os demais casos ainda sem conclusão.

O comando recusa plano não congelado, missão em pausa ou orçamento esgotado. Um ID desconhecido, repetido ou que não esteja pronto para autoria recusa a chamada inteira. Sem IDs, esses casos aparecem só em `pending`. O tempo é medido até `asOf` ou o último evento, por isso atualize `asOf` antes de gerar a ficha. A ficha não leva o conteúdo das análises isoladas. O diário completo permanece com o coordenador.

Sem `--plan`, a ficha não traz `proof`, `dataMode` nem `runs`. O coordenador entrega esses três campos a C junto da ficha, copiados do [plano de cobertura](automacao.md#conferir-o-plano-anterior-à-geração) para cada `criterion.id` citado. Se um deles faltar, C pede o dado antes de escrever a prova. C pede o plano original só se faltar algo e não transcreve casos. D recebe a revisão completa: plano original, diário, specs e rastros.

### Ficha com o plano de cobertura

```powershell
qa automation api brief diario.json P02 --plan plano.json
qa automation api brief diario.json P02 --plan plano.json --previous ficha-anterior.json
```

`--plan` lê o mesmo plano usado pelo `--plan` dos gates. A ficha ganha `delivery`, `coveragePlan` (`file` e `sha256`) e, em cada caso, `layer`, `proof`, `dataMode` e `runs`. `proof` e `dataMode` são opcionais no plano. Quando faltam, o caso traz `absent` com os nomes. C pede o dado e não o deduz.

A ficha é recusada quando:

- o `environment` da entrega do plano difere do `environment` da missão;
- um item do plano cita um critério que nenhum caso do diário usa;
- a revisão do critério difere entre plano e diário;
- um caso escolhido usa um critério que não está no plano;
- o plano repete um critério, omite ou repete `runs`, ou tem formato inválido.

Todo item do plano precisa de um caso no diário. Para uma missão menor que o plano do gate, use uma cópia do plano só com os critérios da missão.

`--previous` compara uma ficha anterior, gerada com `--plan`, e exige `--plan`. Cada caso ganha `reuse` com `status` e `reasons`. O status `reusable` exige mesma missão, entrega, revisão do caso, critério e revisão, revisão da regra, condição, esperado, camada, `proof`, `dataMode` e `runs`, sem crítica aberta. A ordem de `runs` não importa. Qualquer diferença ou dado ausente dá `rework`. `reusable` não aceita a prova por si: D ainda revisa a evidência.

Caso e critério têm IDs diferentes. Não use um no lugar do outro.

| Onde | Identificador |
| --- | --- |
| Diário e ficha | `id` do caso, como `P02`, e `criterion.id`, como `C4` |
| Plano de cobertura | `id` em `planned`, igual a `criterion.id` |
| Escopo do gate e parecer | `id` igual a `criterion.id` e o `binding` da comparação que o prova |
| Índice de limpeza (`--cleanup`) | `criterion` igual a `criterion.id`, o mesmo `binding` do escopo e `caseId` do caso capturado na execução, igual a `identity.case` do recibo de dados |

O `caseId` do índice de limpeza pode diferir do `id` do caso no diário da missão. Copie-o do recibo de dados. Usar `P02` quando a captura registrou outro ID leva à recusa da limpeza.

Mantenha `criterion.id` e sua revisão do diário ao parecer e registre quais casos cada `binding` prova. Dois casos podem citar o mesmo critério. Nesse caso há uma só entrada no plano de cobertura e um só `binding` no escopo. Se os casos exigem comparações distintas, peça critérios próprios ao responsável pela regra antes de gerar. Sem isso, registre o caso que o parecer não confere.

Registre o custo por prova aceita, com todas as tentativas e devoluções no numerador. Não declare economia sem medição comparável.

## Retomar e encaminhar

C reserva o identificador da tentativa e o salva no diário antes da execução. Uma tentativa aberta recomenda `record_attempt`. Ao retomar, confira se já há evidência terminal ou reconcilie a interrupção com o diário de dados antes de iniciar trabalho novo. D revisa a evidência terminal. Uma interrupção segue para recuperação técnica com aprovação do QA antes de nova tentativa. Uma divergência de produto recebe encaminhamento de investigação e uma decisão do responsável.

Uma correção de implementação exige outra revisão de spec. Uma omissão volta a A e B e cria uma revisão do plano. A mantém os casos anteriores, registra o que mudou e inclui novos casos quando pertinentes. Os casos sem impacto mantêm as revisões e os pareceres já registrados. Uma obrigação pendente permanece visível mesmo quando seu ambiente está indisponível. Casos aprovados podem seguir enquanto outros aguardam uma decisão do responsável.

Há até duas devoluções de revisão por etapa e caso, dentro do teto global. Uma crítica com a mesma chave durante esse limite exige terceiro parecer. Ao alcançar o limite ou faltar terceiro responsável, a pendência e a crítica permanecem na saída. O teto contabiliza eventos, unidades de trabalho e tempo decorrido, inclusive pausas. Use `asOf` opcional para avaliar tempo adicional desde o último evento. Um recibo terminal de trabalho já reservado ainda entra após o teto e seus custos continuam registrados. Novas ações exigem uma missão formalmente retomada dentro do orçamento ou um novo escopo autorizado quando o teto já tiver sido esgotado.

## Ler a saída

- `next` traz código da ação, responsáveis, casos e, quando há tentativas abertas, seus identificadores.
- `plan` traz a revisão atual, a última revisão congelada e o estado e a revisão de cada caso. `pending` conserva críticas, responsável e decisão de todos os casos sem conclusão.
- `budget` traz limites, consumo e dimensões esgotadas. `pause` registra o controle atual. `history` conserva as entradas normalizadas, com as análises iniciais liberadas em conjunto.

`complete` indica conclusão da coordenação. A validade da evidência, a identidade real dos participantes e a guarda do diário dependem do processo externo. Use o [mapa de cobertura](mapa-cobertura.md), [a auditoria](automacao-auditoria.md) e o vínculo revisado para verificar entrega, tentativas, comparações e eventual crédito de cobertura.
