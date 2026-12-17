---
name: qa-reportar
description: Preparar um chamado local revisável após confirmação independente de um defeito funcional investigado.
---

# Chamado local

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Use `handoff F1` para obter o relato reproduzível. Confira a regra, a versão, a massa, o menor conjunto de passos e a relação entre os resultados registrados e o impacto. Registre o parecer independente em `review`. Agrupe manifestações da mesma falha após conferir o comportamento e a evidência de cada uma.

Ao citar um parecer, separe o resultado registrado da autoria, da independência e da vigência. Atribua essas propriedades somente quando houver evidência. Se faltarem, identifique o que ainda precisa ser verificado e mantenha o chamado pendente. Diferencie o que já aconteceu do próximo passo recomendado.

Use `bug F1` com o último parecer `confirmed`. Revise o Markdown e o JSON em `.qa/bugs/F1/`, inclusive os links para planos e resultados. Use o mesmo comando para consultar o histórico. Mantenha o chamado e suas evidências no ambiente local.

Quando existir, consulte o guia escuro local `.qa/F1.html` pelo relatório geral. Confira a sequência, o controle e a fonte com as evidências. Uma ficha de validação baixada pelo leitor é um registro local e não concede o parecer `confirmed`. O chamado continua condicionado à revisão formal.

No [ciclo assistido](../../docs/ciclo.md#compartilhar-a-decisão-entre-missões), confira a fonte e o critério exatos quando autorizados. Confronte o último parecer com a revisão do relatório. Um parecer refutado, superado ou inconclusivo impede usar uma confirmação anterior. Preserve as referências no rascunho privado e deixe a regra do produto intacta.
