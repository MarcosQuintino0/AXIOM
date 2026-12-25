# Versões e entregas

Separe três identificadores. O pacote segue MAJOR.MINOR.PATCH. A revisão de uma estratégia como 43.1 identifica a skill em uma avaliação. Um nome como EXP-0042 ou 2026-12-25-assunto identifica um experimento. Os dois últimos não alteram a versão do pacote.

Para uma correção compatível, incremente PATCH. Para uma capacidade compatível, incremente MINOR. A fase 0.x é de desenvolvimento inicial. Documente incompatibilidades e instruções de migração. Depois de 1.0.0, alterações incompatíveis incrementam MAJOR. Uma promoção da develop nunca cria uma versão automaticamente.

## Desenvolvimento sem disputa pelo número

Começamos o ciclo `0.1.0-dev.1` na develop. `V0.0.1` é a tag histórica. Aponte a revisão instalada com `npm run --silent qa -- --version`. Em um checkout, use `npm run --silent entrega` para obter também o SHA. Por exemplo, `V0.1.0-dev.1+gabc123456789` identifica uma compilação de desenvolvimento. Use o SHA completo para revisão e confira o estado local antes de atribuir um resultado ao commit.

| Impacto do PR | Decisão no ciclo |
| --- | --- |
| Interno, documentação, testes ou experimento desligado | Mantenha o número. O SHA identifica a mudança. |
| Correção compatível | Inclua no ciclo aberto. Se for a primeira mudança após 0.1.0 estável, abra 0.1.1-dev.1. |
| Capacidade compatível | Use o próximo MINOR da última versão estável. Se o ciclo já for esse, mantenha-o. Uma capacidade em 0.1.1-dev.1 eleva o alvo para 0.2.0-dev.1. |
| Quebra de contrato | Registre ADR, impacto e migração. Em 0.x avance pelo menos um MINOR da estável. A partir de 1.0.0 avance MAJOR. |

Classifique pelo maior impacto acumulado desde a última estável. Avance `dev.N` quando escolher uma nova prévia para comparação. Ao congelar uma candidata use `rc.1`, depois `rc.2` se mudar. A versão final retira o sufixo e exige nova validação do SHA, inclusive quando só mudarem os metadados. Não atribua o mesmo número a pacotes diferentes distribuídos como prévias.

Após uma publicação, o primeiro PR com impacto no produto já abre o próximo ciclo. No fechamento de uma capacidade utilizável ou de uma correção urgente, registre no PR se o conjunto está pronto para propor uma candidata. Em caso de adiamento, registre o motivo e o próximo marco verificável. Essa decisão não bloqueia outras entregas na develop.

### Atualização dos metadados

Em um checkout limpo, use `npm version 0.1.0-rc.1 --no-git-tag-version --ignore-scripts` apenas quando esse for o número escolhido. Confira o diff de `package.json`, da raiz e da entrada vazia de `packages` no lockfile. Atualize o destaque do README e o primeiro título de nível dois do CHANGELOG. Mantenha o histórico anterior. Rode `node --import tsx --test tests/contracts/decision-records.test.ts` para detectar divergências. Nenhuma dessas etapas cria uma publicação. Veja o [ADR 0003](../arquitetura/decisoes/0003-versoes.md).

## Preparar sem publicar

1. Confira a última tag, `origin/main`, `origin/develop` e o [histórico](../../CHANGELOG.md). Compare o intervalo completo e teste o conjunto. Não inclua experimentos ainda inconclusivos.
2. Prepare os metadados da candidata em branch de release. Antes de trocar o título da seção em desenvolvimento, reúna as [mudanças pendentes](../../mudancas/README.md) com `npm run registros -- --reunir`. Mantenha package.json e package-lock.json consistentes, sem criar tag. Integre ajustes na develop pelo fluxo normal e congele o SHA final em uma branch de release própria se a develop continuar avançando.
3. Gere o [relatório HTML escuro](../releases/modelo.html) com os resultados reais. Inclua PRs, diferenças, testes, perdas, diagramas, limitações e plano de reversão. A recomendação precisa identificar o SHA exato. Candidata com novos commits exige nova avaliação.

## Publicar com autorização

Apresente a candidata ao proprietário. Somente após autorização explícita para essa publicação, abra o PR da candidata para main. Confira o SHA autorizado, CI e revisão antes de integrar por merge preservando o histórico. A autorização para atualizar main não basta para criar tag ou publicar GitHub Release. Confirme o escopo de cada operação. Nunca use o comando de integração em develop para publicar.

Verifique o SHA resultante, a versão e o estado remoto. Quando houver publicação de tag autorizada, associe-a ao commit publicado. Traga diferenças de conteúdo de volta para develop por PR. Uma reversão em main também exige autorização.
