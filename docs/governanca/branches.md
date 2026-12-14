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
