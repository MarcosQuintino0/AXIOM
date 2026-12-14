# Versões e entregas

Separe três identificadores. O pacote segue MAJOR.MINOR.PATCH. A revisão de uma estratégia como 43.1 identifica a skill em uma avaliação. Um código EXP-0042 identifica um experimento. Os dois últimos não alteram a versão do pacote.

Para uma correção compatível, incremente PATCH. Para uma capacidade compatível, incremente MINOR. A fase 0.x é de desenvolvimento inicial. Documente incompatibilidades e instruções de migração. Depois de 1.0.0, alterações incompatíveis incrementam MAJOR. Uma promoção da develop nunca cria uma versão automaticamente.

## Preparar sem publicar

1. Confira a última tag, `origin/main`, `origin/develop` e o [histórico](../../CHANGELOG.md). Compare o intervalo completo e teste o conjunto. Não inclua experimentos ainda inconclusivos.
2. Prepare os metadados da candidata em branch de release. Mantenha package.json e package-lock.json consistentes, sem criar tag. Integre ajustes na develop pelo fluxo normal e congele o SHA final em uma branch de release própria se a develop continuar avançando.
3. Gere o [relatório HTML escuro](../releases/modelo.html) com os resultados reais. Inclua PRs, diferenças, testes, perdas, diagramas, limitações e plano de reversão. A recomendação precisa identificar o SHA exato. Candidata com novos commits exige nova avaliação.

## Publicar com autorização

Apresente a candidata ao proprietário. Somente após autorização explícita para essa publicação, abra o PR da candidata para main. Confira o SHA autorizado, CI e revisão antes de integrar por merge preservando o histórico. A autorização para atualizar main não basta para criar tag ou publicar GitHub Release. Confirme o escopo de cada operação. Nunca use o comando de integração em develop para publicar.

Verifique o SHA resultante, a versão e o estado remoto. Quando houver publicação de tag autorizada, associe-a ao commit publicado. Traga diferenças de conteúdo de volta para develop por PR. Uma reversão em main também exige autorização.
