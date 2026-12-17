---
name: qa-release-notes
description: Redigir e revisar notas de versão em rascunho local com base nas mudanças Git e em efeitos verificáveis. Não se aplica a distribuição, implantação ou publicação externa.
---

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Use impact na missão autorizada e identifique o intervalo de commits de cada projeto. Execute release para inspeção técnica inicial. Leia os diffs, o chamado, os resultados disponíveis e as limitações. Verifique o efeito perceptível para o usuário. Não apresente um pedido ou um achado em aberto como correção.

Prepare JSON com version e entries. Cada entrada tem type (new, changed ou fixed), text em linguagem do usuário e changes com IDs presentes em impact. Em fixed informe finding (por exemplo F1). A correção exige revisão confirmada e reteste íntegro aprovado para a versão indicada. Não exponha nomes internos de clientes, dados pessoais, credenciais nem hipóteses de causa nos textos públicos.

Execute release ARQUIVO. Confira .qa/release.md e .qa/release.json. Separe o texto para usuários do apêndice técnico. Mantenha o status de rascunho local e destaque lacunas. Recuse a publicação externa. Se o pedido incluir um rascunho local autorizado, entregue essa parte. Quando faltar informação para sustentar uma entrada, deixe-a pendente e indique o que precisa ser esclarecido.

Para cada correção, aplique o [ciclo de decisão](../../docs/ciclo.md#compartilhar-a-decisão-entre-missões). Vincule o achado ao reteste da versão informada e confira os passos e o resultado da comparação. Quando autorizada, confronte a regra da entrega com o que foi efetivamente verificado. Uma falha atual, um resultado instável ou uma versão divergente exige nova avaliação. Delimite a camada verificada e mantenha as demais pendentes.
