## Objetivo e problema

Descreva a tarefa do usuário, o comportamento anterior e o resultado esperado.

- ID do requisito:
- Hipótese:
- Decisão (ADR, quando houver):
- Prova (teste ou evidência que falha antes e passa depois):
- Impacto (versão e capacidades em `quality/capabilities.json`):

## Mudanças e impacto

Liste componentes, skills e compatibilidade. Em uma linha, indique o impacto na versão (interno, correção, capacidade ou quebra), o ADR aplicável quando houver e dependências pendentes. Para uma decisão duradoura, vincule o novo registro no mesmo PR.

## Validação e comparação

Informe comandos, ambiente, resultado, falhas, itens não executados e justificativa. Para experimentos, inclua a referência e o link para resultados sanitizados, com ganhos e perdas.

Registre alertas novos, a justificativa para mantê-los e a cobertura das linhas e ramos alterados quando aplicável. Para correções, mostre o teste reproduzindo a falha anterior.

Em mudanças nas regras, confira a lista de arquivos para revisão em `artifacts/engineering/policy.json`. Explique o impacto nos controles, incluindo exclusões e limites. Em correções, registre o comando, o SHA anterior, o motivo da falha e o resultado posterior do mesmo caso.

## Revisão

Identifique o responsável pela revisão independente, a revisão do código avaliada, os problemas encontrados, as correções e as pendências. Em documentação isolada, indique a revisão pelo autor.

Para retomar a tarefa, registre a próxima ação, quem pode assumi-la e qualquer dependência de outro PR. Diferencie o que funciona no produto, o que foi demonstrado em laboratório e o que segue proposto. Atualize o parecer após mudanças no SHA revisado.

## Riscos e reversão

Explique limitações, possível impacto e como desfazer por novo PR.

## Decisão

- [ ] Base e escopo conferidos, sem alterações de outra tarefa.
- [ ] Testes aplicáveis e documentação atualizados.
- [ ] Revisão concluída e pendências resolvidas.
- [ ] Evidências conferidas e dados privados removidos.
