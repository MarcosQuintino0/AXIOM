---
name: qa-regressao
description: Selecionar e executar regressões locais validadas com referências de código e evidências.
---

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Na missão fechada execute suite para consultar os testes promovidos e disponíveis. Leia a análise de impacto e as regras de cada cenário. O campo overlap é uma aproximação textual. Não descarte automaticamente os cenários sem correspondência. Selecione fluxos afetados e controles adjacentes, justificando as exclusões.

Confira versão, ambiente local e massa sintética restaurada. Com autorização para executar, use suite ARQUIVO com execute, synthetic, findings, url e version. O executor verifica a revisão vigente e o conteúdo gerado antes de executar os passos. Não importa código arbitrário do projeto. Um erro técnico interrompe a sequência. Registre falhas de preparo separadas de regressões confirmadas. Informe os casos omitidos e o arquivo de resultado. Não publique os dados da sessão.

No [ciclo assistido](../../docs/ciclo.md#compartilhar-a-decisão-entre-missões), use o critério autorizado para identificar o efeito que cada comparação protege. Confira os registros do reteste que permitiu promover o cenário. Diferencie seleção, execução e capacidade demonstrada de detectar o erro. Uma prova ausente exige reavaliação antes de reutilizar o teste.
