# Branches e isolamento

| Destino | Regra |
|---|---|
| `main` | Referência oficial. Só recebe uma candidata autorizada pelo proprietário. |
| `develop` | Integração por PR aprovado. O agente pode concluir sem aceite manual. |
| `codex/feature/*` e `codex/improvement/*` | Nova capacidade ou evolução de uma já existente. |
| `codex/fix/*`, `codex/refactor/*` e `codex/docs/*` | Correção, mudança estrutural ou documentação isolada. |
| `codex/experiment/*` | Hipótese isolada até a avaliação. |
| `codex/release/*` | Candidata congelada. Alterações necessárias voltam à develop por PR. |

Confira `git remote -v`, `git status -sb`, `git worktree list` e `git fetch origin main develop`. Se houver outra tarefa em andamento, preserve o checkout. Use um novo worktree na área gerenciada pelo cliente. Exemplo em um checkout disponível e limpo:

```sh
git switch --no-track -c codex/fix/painel-mobile origin/develop
git push -u origin codex/fix/painel-mobile
```

Use o push após selecionar e confirmar os arquivos da tarefa. Se a base avançar, incorpore `origin/develop` na branch, revise o diff e repita as verificações. Não reescreva o histórico compartilhado.

Para trazer uma alteração já publicada em main, use uma branch de sincronização iniciada na develop, incorpore a main e abra PR para develop. Se ambas as árvores já forem idênticas, não há conteúdo a integrar. Confira o estado real de cada sessão antes de limpar uma branch integrada. Preserve trabalho não publicado e qualquer branch alheia.

## Fechamento dos worktrees

O trabalho concluído deve poder ser usado a partir de um checkout novo de `origin/develop`. Um diretório local, um push ou um PR aberto não comprovam a entrega.

1. Antes de iniciar, confira `git worktree list --porcelain`, o estado de cada checkout envolvido, as branches remotas e os PRs em andamento. Use uma branch curta a partir da base atual. Evite começar uma segunda implementação quando o trabalho já existe em outra pasta.
2. Se uma capacidade depender de outra branch, registre a dependência no PR. Integre a base primeiro e confira o conjunto na develop atualizada. Para a base de conhecimento, exercite o cadastro de uma fonte sintética, a consulta e a invalidação de uma revisão antiga.
3. Ao concluir, informe o PR, o SHA integrado e as verificações. Em caso de bloqueio, identifique a branch, o caminho, o que ficou fora da develop e o próximo passo. Não deixe uma entrega pendente apenas na memória da sessão.
4. Depois do merge, verifique a revisão exata do PR e o commit alcançável pelo destino. Com squash os identificadores diferem. Antes de limpar uma branch autorizada, confira também se ela avançou e se há arquivos locais, trabalho de outro agente ou material de QA a preservar. Mantenha `main` e `develop`. A limpeza de branches integradas não autoriza descartar trabalho sem integração.

## Conhecimento compartilhado

O repositório distribui a habilidade, os contratos, exemplos sintéticos e testes. Cada produto mantém seu acervo na área privada de QA autorizada. Siga o [cadastro por produto](../engenharia/onboarding.md) para preservar organização, versão, origem e revisão. O [parecer independente](../engenharia/parecer-conhecimento.md) distingue uma regra aprovada de uma observação. Não envie dados de cliente para a branch de código.
