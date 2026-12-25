# Integração em develop

A autorização permanente está em [AGENTS.md](../../AGENTS.md). O agente que está conduzindo a tarefa acompanha o PR até a conclusão. O GitHub executa os testes. Não há robô com permissão de escrita vigiando PRs externos.

1. Rode `npm run antes-de-enviar` e confira `git diff --check`, o diff completo contra `origin/develop` e o conjunto preparado para commit. Adicione apenas arquivos da tarefa. Faça commit e push na branch própria.
2. Abra um rascunho pelo GitHub ou por `gh pr create --draft --base develop --head BRANCH --title TITULO --body-file ARQUIVO`. Preencha o [modelo](../../.github/pull_request_template.md) explicitamente, inclusive enquanto ele estiver disponível apenas na develop.
3. Realize a [revisão](qualidade.md). O agente responsável confere o parecer, resolve objeções e compara o SHA completo de `git rev-parse HEAD` com o avaliado. Registre os resultados no PR. Só então use `gh pr ready NUMERO`, coloque o rótulo com `gh pr edit NUMERO --add-label pronto-para-integrar` e acompanhe `gh pr checks NUMERO --watch`.
4. Confirme novamente o escopo, o parecer independente e a origem do PR. Use GitHub CLI autenticada e substitua os dois argumentos pelos valores verificados. A primeira chamada só consulta. A segunda solicita o merge por squash.

```sh
npm run integrar -- NUMERO SHA_COMPLETO
npm run integrar -- NUMERO SHA_COMPLETO --integrar
```

O comando aceita apenas o repositório do QA Intelligence e uma origem interna de trabalho para develop. Confere se a base faz parte do histórico, se o PR está aberto, pronto e com o rótulo `pronto-para-integrar` e se `Aprovação` e `Aprovação Windows` terminaram com sucesso. Aprovação de execução de rascunho não vale. Outras verificações pendentes ou falhas também impedem a integração. Reconsulta o PR e vincula o merge ao SHA revisado. O comando não avalia o conteúdo do parecer. Essa responsabilidade cabe ao agente.

5. Atualize as referências com `git fetch origin main develop`. Siga a [conferência de entrega](branches.md#conferência-de-entrega) e rode `npm run entrega -- --confirmar SHA_DO_MERGE`. Confira o commit integrado em `origin/develop`, o estado da main e a ausência de alterações pendentes. Informe o resultado ao usuário. Em falha de rede, confira o estado do PR antes de repetir a operação.

## Quando parar

Com CI indisponível, revisão ausente, objeção não resolvida ou conflito de escopo, mantenha o PR aberto. Não use opção administrativa para forçar a integração. Em caso de regressão após o merge, abra uma branch de correção para reverter o commit por novo PR. Não faça reset na develop.

Esta é uma política do agente. Sem proteção nativa no GitHub, outro cliente ainda pode gravar diretamente e uma alteração simultânea da base após a consulta final permanece possível. Evite merges concorrentes.
