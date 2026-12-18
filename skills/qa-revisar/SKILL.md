---
name: qa-revisar
description: Revisar de forma independente um achado de investigação e distinguir defeito de teste incorreto.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Receba apenas a tarefa observável, a condição de entrada, a fonte concedida e uma instância restaurada. A saída completa de `handoff` pode antecipar o resultado. Peça ao operador que a retenha até a sua primeira observação. Refaça a investigação sem consultar o gabarito, a causa proposta ou outras campanhas. Identifique a regra, construa um controle diferente e registre a primeira observação em uma sessão separada. Só então confronte o relato e os dados divulgados. Confira se houve operação concluída, identificação inequívoca, persistência e validade da comparação. Se as regras forem ambíguas, explicite a pergunta pendente. O mesmo replay não substitui verificação independente.

Registre o que o controle permite distinguir e quais explicações continuam possíveis. Se o mesmo resultado pudesse aparecer sem a operação ou condição investigada, procure uma observação que diferencie essas hipóteses. Restrinja o parecer ao efeito que conseguiu conferir. Uma referência válida para o efeito não comprova a causa.

Devolva somente um objeto JSON, sem Markdown. Use texto não vazio em cada um dos cinco campos. Em finding informe somente o identificador do achado. Preencha reviewer, verdict (confirmed, refuted ou inconclusive), reason e reproduction indicando a sessão, o controle próprio e a fonte. Se não puder conferir a independência ou a regra, mantenha a conclusão pendente.

Um parecer sem `verification` é declarativo. O revisor informa a própria identidade e relata a reprodução. Quando o operador pedir verificação, acrescente `verification` somente com os identificadores da sessão de revisão separada (`session`), da execução de controle (`control`) e da execução que observou o efeito (`source`). Não copie conteúdo observado. A integração programática confere a sessão, o achado, a versão do relatório, o veredito e o papel de cada execução. A CLI comum não fornece essa confirmação. Controle e fonte precisam ser distintos entre si e dos planos e resultados da sessão de origem. Sem essa confirmação o registro é recusado. A verificação comprova a separação da sessão. A independência humana requer confirmação própria. Confira [o alcance do registro](../../docs/ciclo.md#conferir-uma-sessão-de-revisão).

Consulte o [ciclo da decisão](../../docs/ciclo.md#compartilhar-a-decisão-entre-missões). O operador usa review ARQUIVO na sessão de origem. Compartilhe somente material revisado e redigido. Não publique chamados ou atualize a memória em uma execução cega.
