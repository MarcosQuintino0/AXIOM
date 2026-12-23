# 0063 · Esperados independentes e V3 de automação

Estado · Aceita · 2026-12-22

## Contexto

Quem escreve um teste com ajuda de IA pode copiar a resposta do backend como esperado, trocar o esperado ou apagar uma comparação para a suíte ficar verde. O [gate](../../automacao.md#4-revise-documentação-e-entrega) confere execução, revisão e controle. Ele não confere de onde saiu cada valor nem se a suíte ficou mais fraca que a anterior.

Outras três dificuldades apareceram na autoria. Um caso parametrizado sumia do inventário estático, e isso levava a juntar variações em um só teste. O catálogo repetia textos e só mostrava códigos. A escolha do que testar dependia da memória do autor.

## Decisão

- Criar `qa automation oracle` para [conferir os esperados](../../automacao-esperados.md). O autor declara cada asserção. A regra aprovada, o parecer do revisor e a versão anterior ficam em arquivos separados. Um selo guardado pelo operador fixa esses arquivos.
- Somar essa conferência aos gates pela opção `--oracle`. Sem a opção, os gates continuam iguais.
- Reconhecer em `standards check` a [parametrização](../../automacao-padroes.md) com título completo e literal em dados declarativos. O que não pode ser provado sem executar continua como achado.
- Aceitar no [catálogo de regras](../../automacao-regras.md) um manifesto `schema: 2`, com nomes legíveis, referências tipadas geradas e página de cobertura separada. Os códigos históricos não mudam.
- Criar `qa automation risk` para [selecionar famílias de teste por característica e risco](../../automacao-risco.md) e gerar combinações de pares.
- Oferecer `--layout v3` na criação de suítes de API, com a captura em `tools/infra/`.

Tudo é opcional. Os formatos estão nos [contratos da V3](../../automacao-v3.md).

Alternativas descartadas:

- Interpretar o texto da regra para deduzir o esperado. O resultado não seria determinístico e pareceria uma aprovação.
- Aceitar a autodeclaração do autor de que a regra foi aprovada. É a falha que se quer evitar.
- Tornar o selo obrigatório nos gates. Entregas hoje válidas seriam recusadas sem uso observado que justifique a mudança.
- Executar os módulos de dados para descobrir os casos. Uma conferência estática passaria a rodar código da suíte.
- Tornar o novo formato de pastas o padrão. Mudaria caminhos e hashes já usados como evidência.
- Exigir número mínimo de casos. Uma quota premia volume e não risco coberto.

## Consequências

Há mais dois comandos, um formato de manifesto e um formato de suíte a manter. O autor escreve um arquivo a mais e o revisor aprova por asserção. O ganho esperado é detectar uma mudança de esperado ou uma comparação enfraquecida antes do aceite. Esse ganho ainda não foi medido em suítes reais. Impacto MINOR compatível, sem mudar o número da versão em desenvolvimento.

Limites. O selo prova que os arquivos não mudaram desde a selagem. Não prova quem os escreveu, se a pessoa tinha autoridade ou se a revisão foi feita às cegas. A CLI não lê a regra em linguagem natural e não descobre uma comparação que o autor deixou de declarar. A classificação por risco depende das características informadas. As heurísticas de isolamento pedem revisão e podem errar.

Rever quando houver entregas reais que mostrem bloqueios sem motivo, enfraquecimentos que escaparam ou custo de revisão maior que o ganho.

Reversão. Retirar os comandos `oracle` e `risk`, a opção `--oracle`, o `schema: 2` e `--layout v3`. Suítes já criadas em V3 continuam executáveis, porque não dependem da CLI para rodar. A volta de um catálogo ao `schema: 1` conserva códigos e IDs de casos.
