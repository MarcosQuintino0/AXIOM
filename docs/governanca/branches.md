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

## Autonomia sem perder trabalho

| Destino do envio | Quem autoriza |
| --- | --- |
| Branch temporária própria em `MarcosQuintino0/AXIOM` | O agente faz commit e push do trabalho solicitado sem pedir permissão. Confira `git remote get-url --push --all origin` antes do envio. |
| Integração em develop | O agente conclui o PR revisado e aprovado pelos controles. |
| Main, tag, release, histórico reescrito ou administração | Aplique os limites de [AGENTS.md](../../AGENTS.md). |
| Outro projeto, inclusive fork, laboratório ou suíte de cliente | Autorização explícita para a operação, o repositório e a branch. Permitir commit não autoriza push. Durante uma investigação, os fontes do produto continuam somente leitura. |

Faça commits pequenos por resultado verificável. Prefira um título como `fix: impedir a reutilização de uma tentativa`. Envie o primeiro conjunto coerente e abra o PR em rascunho. Antes de uma pausa ou troca de responsável, envie o progresso seguro e registre o teste pendente e o próximo passo no mesmo PR. Se não puder enviar, indique o motivo e a pasta local ao proprietário. Não envie acervos, dados privados ou evidências brutas. Use o PR como registro único da entrega.

## Fechamento dos worktrees

O trabalho concluído deve poder ser usado a partir de um checkout novo de `origin/develop`. Um diretório local, um push ou um PR aberto não comprovam a entrega.

1. Após atualizar as referências, rode `npm run entrega`. Antes de iniciar, confira `git worktree list --porcelain`, o estado de cada checkout envolvido, as branches remotas e os PRs em andamento. Use uma branch curta a partir da base atual. Evite começar uma segunda implementação quando o trabalho já existe em outra pasta.
2. Se uma capacidade depender de outra branch, registre a dependência no PR. Integre a base primeiro e confira o conjunto na develop atualizada. Para a base de conhecimento, exercite o cadastro de uma fonte sintética, a consulta e a invalidação de uma revisão antiga.
3. Ao concluir, informe o PR, o SHA integrado e as verificações. Em caso de bloqueio, identifique a branch, o caminho, o que ficou fora da develop e o próximo passo. Não deixe uma entrega pendente apenas na memória da sessão.
4. Depois do merge, verifique a revisão exata do PR e o commit alcançável pelo destino. Com squash os identificadores diferem. Antes de limpar uma branch autorizada, confira também se ela avançou e se há arquivos locais, trabalho de outro agente ou material de QA a preservar. Mantenha `main` e `develop`. A limpeza de branches integradas não autoriza descartar trabalho sem integração.

### Conferência de entrega

Execute na raiz do checkout. O primeiro comando de consulta funciona sem rede depois do fetch. Para confirmar, substitua o parâmetro pelo SHA completo de `mergeCommit.oid` retornado pelo GitHub para o PR integrado.

```sh
git fetch origin main develop
npm run --silent entrega
gh pr view NUMERO --json state,headRefOid,baseRefName,mergeCommit
npm run --silent entrega -- --confirmar SHA_DO_MERGE
```

Confira no GitHub `MERGED`, o destino `develop` e a igualdade entre `headRefOid` e o SHA revisado. O comando local confere apenas se o commit indicado pertence ao histórico de `origin/develop`. Uma referência antiga pode enganar. Se o fetch falhar, mantenha a entrega pendente. Em squash, use o commit de integração. Uma reversão posterior requer verificar também o conteúdo atual.

Informe o estado de `developRun` retornado nessa conferência. A suíte completa roda na CI após o merge. Prossiga com a limpeza sem aguardar o fim da execução. Informe falhas observadas e diferencie uma execução pendente de uma aprovada.

O inventário usa as referências deste clone. Mostra as branches locais e remotas de trabalho, os SHAs de stash e cada pasta com caminho, revisão, branch e estado. `cleanDetached` conta pastas limpas sem branch. Confira também seus commits em `worktrees`, pois uma pasta limpa pode conter um commit sem outra referência. A lista não lê arquivos ignorados nem outros clones. Mantenha os caminhos locais fora do PR.

Uma branch listada pode já ter sido integrada. Confirme o PR e o estado da pasta novamente antes de limpar. Preserve alterações posteriores, verifique o SHA atual no remoto e encerre apenas as referências próprias da tarefa. Em dúvida, identifique a pendência. Uma tarefa paralela de outra pessoa não bloqueia a entrega atual.

### Limpeza no fechamento

Prefira o checkout principal livre e uma branch temporária. Crie um worktree quando houver atividade paralela ou necessidade de isolamento. Ao criar, registre no contexto local da tarefa o caminho, a branch e a finalidade. Mantenha dados duráveis no espaço de QA autorizado fora da pasta temporária.

Depois da conferência de entrega, o agente responsável conclui o seguinte fluxo sem pedir nova autorização para a própria cópia temporária.

1. Saia da pasta temporária. A partir do checkout principal, compare o caminho absoluto com `git worktree list --porcelain` e o inventário da tarefa. Preserve a primeira entrada, pastas bloqueadas, em uso, de outras sessões ou de finalidade incerta. Verifique com o responsável antes de encerrar uma retenção existente.
2. Confira se o HEAD ainda é o revisado e entregue, inclusive após squash. Para uma revisão sem branch, prove sua origem e destino. Preserve qualquer commit exclusivo antes de prosseguir. Uma branch apagada ou uma pasta limpa, isoladamente, não provam entrega.
3. Execute `git -C "CAMINHO" status --porcelain -uall` e `git -C "CAMINHO" ls-files --others --ignored --exclude-standard --directory`. Pare diante de alterações, arquivos novos, operação Git em andamento ou conteúdo desconhecido. Verifique os diretórios ignorados. Guarde evidências, dados privados e personalizações em local autorizado e confira a recuperação. Dependências e builds reproduzíveis podem ser descartados.
4. Reconfira o caminho, o SHA e o estado imediatamente antes de `git worktree remove "CAMINHO"`. Não use força, remoção recursiva avulsa ou limpeza global. Se a remoção falhar, preserve a pasta e registre o impedimento. Só depois limpe a branch da tarefa, conferindo se ela avançou.
5. Confira `git worktree list --porcelain` e `npm run entrega`. O caminho temporário deve ter saído do inventário. Informe as exceções com motivo, responsável e condição de retomada. Uma exceção de outra tarefa não bloqueia a atual.

Se o diretório já tiver desaparecido, investigue o registro local separadamente. `git worktree prune --dry-run --verbose` mostra candidatos obsoletos e não remove pastas existentes. Consulte o [ADR 0005](../arquitetura/decisoes/0005-worktrees.md).

## Conhecimento compartilhado

O repositório distribui a habilidade, os contratos, exemplos sintéticos e testes. Cada produto mantém seu acervo na área privada de QA autorizada. Siga o [cadastro por produto](../engenharia/onboarding.md) para preservar organização, versão, origem e revisão. O [parecer independente](../engenharia/parecer-conhecimento.md) distingue uma regra aprovada de uma observação. Não envie dados de cliente para a branch de código.
