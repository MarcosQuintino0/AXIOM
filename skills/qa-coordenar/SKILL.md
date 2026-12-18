---
name: qa-coordenar
description: Distribuir riscos e tarefas de QA entre responsáveis, administrar reservas e orçamento, consolidar evidências e solicitar revisão independente.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

Na [autoria de API](../qa-automatizar-api/SKILL.md), use o [diário específico](../../docs/automacao-api-fluxo.md) para conciliar análises, controlar devoluções e registrar tentativas. Não encaminhe uma spec permanente ao executor investigativo. Guarde o gabarito fora dos contextos de todos os autores.

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Use somente uma missão local autorizada. Execute orient, consulte a regra e as mudanças relevantes, depois registre os riscos com plan. Se uma hipótese atravessar áreas, separe as responsabilidades e declare dependências. Consulte pulse.

Quando uma tarefa exigir prova anterior, confira os [pré-requisitos da missão](../../docs/equipe.md#quando-uma-tarefa-precisa-esperar). `after` orienta a prioridade. Para `requirements`, distribua apenas tarefas de `available` e mantenha as de `deferred` pendentes. Se faltar prova, confira a fonte, a asserção e a identidade do objeto antes de prosseguir. Preserve as vagas para trabalho independente.

Em missão assistida, com permissão para a mesma entrega, consulte o [critério](../../docs/mapa-cobertura.md#consultar-um-critério) com `product-map criterion` e os [riscos concedidos](../../docs/risco-planejado.md) com `product-map plans`. Uma lista vazia ou com `stale` não comprova ausência de risco. Antes de distribuir vagas, confira a cobertura para priorizar controles. Para compartilhar um risco, releia-o na sessão de origem e confira o critério e a revisão. Use `product-map plan-preview` e só execute `product-map plan-record` com autorização explícita de escrita. O vínculo é uma referência. Não reserva a tarefa nem cria pré-requisito. Só `team` reserva e só `requirements` bloqueia. Respeite as reservas de outros agentes em `team` e envie somente os excertos concedidos. Em avaliação cega, sem concessão ou com material restrito, siga o fluxo local sem consultar o acervo.

1. Para cada vaga que valha o custo, reserve a tarefa com team e JSON {"action":"claim","agent":"qa1","risk":"R1"}. Honre a escolha de modelo e esforço do operador. Compartilhe com o especialista os limites de QA, a atribuição, excertos necessários, regras e contrato de passos. Não envie credenciais nem histórico privado. O cliente pode lançar especialistas em paralelo quando autorizado. Se indisponível, processe localmente e registre o limite.
2. O especialista propõe um plano declarativo e sua justificativa. O coordenador controla a escrita. Confira que a massa é isolada e que a hipótese pode ser refutada. Se o plano for redundante, consulte digest E1 ou evidence E1 N. Registre uma liberação com team {"action":"release","agent":"qa1","id":"T1","note":"motivo"} se não houver teste válido.
3. Informe usage com telemetria acumulada real, quando disponível. Envie team com action execute, agent, id, note e plan no formato de run. Uma duplicata aponta para a evidência anterior. Para repetir intencionalmente, restaure a massa quando necessário e use replay. Se a sessão cair, confira status e o estado do alvo antes de retomar.
4. Volte a pulse após cada mudança de estado. Reserve tempo para controles, dúvidas e reprodução. Ao terminar, consolide as manifestações de uma mesma causa, documente o que não foi coberto, use close e peça revisão independente. Envie primeiro a tarefa observável, a condição de entrada e a referência autorizada. Retenha o handoff completo até o revisor registrar a primeira observação em sessão separada. O encerramento da fila não garante ausência de bugs.
