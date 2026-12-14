---
name: qa-desenvolver
description: Desenvolver o próprio QA Intelligence, criar ou alterar skills, implementar melhorias, conduzir experimentos, validar e integrar PRs na develop ou preparar uma versão. Para investigar uma aplicação use qa-investigar.
---

# Desenvolver o QA Intelligence

1. Confirme o pedido e o repositório. Uma solicitação de análise ou planejamento termina na recomendação. Para implementação, leia [AGENTS.md](../../AGENTS.md) e [branches](../../docs/governanca/branches.md). Verifique remoto, branches, worktrees e estado local. Use um checkout isolado quando houver trabalho em andamento.
2. Defina o efeito observável e o risco da mudança. Escolha as [validações](../../docs/governanca/qualidade.md) antes de editar. Para pesquisa, siga o [protocolo experimental](../../docs/governanca/experimentos.md) e congele a referência antes de testar. Para uma nova skill, crie uma pasta em `skills/`, com nome igual ao campo `name`, descrição de uso e instruções de escopo. Teste um pedido que deve ativá-la e outro que pertence a uma skill existente.
3. Implemente uma mudança por vez. Atualize testes, documentação e a seção pendente do CHANGELOG conforme o efeito. Confira o diff e selecione arquivos explicitamente. Use commits descritivos. Abra um PR em rascunho para `develop`, preencha o [modelo](../../.github/pull_request_template.md) e inclua evidências e limitações reais.
4. Peça a outro agente que revise o diff final contra a base, sem alterar arquivos, fazer push ou integrar. Registre achados e soluções. Corrija as falhas, repita as verificações afetadas e atualize o PR. Interrompa repetições sem nova hipótese. Em bloqueio real, mantenha o PR aberto e explique a pendência.
5. Siga [a integração](../../docs/governanca/desenvolvimento.md) para verificar a revisão exata, sair de rascunho, integrar e confirmar o resultado remoto. Informe PR, commit, testes, riscos e estado da main. Para preparar uma entrega, siga [versionamento](../../docs/governanca/versionamento.md). Aprovar a develop não autoriza publicar.

## Limites

Frontend e backend são somente leitura durante o QA. Fora do fluxo autorizado do QA Intelligence, cada operação de Git requer autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Mantenha a CLI investigativa em somente leitura para Git.
