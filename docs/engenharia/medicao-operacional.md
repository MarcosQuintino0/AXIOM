# Medição operacional das missões

Para comparar o trabalho acumulado em dez entregas, use o [placar da investigação](valor-investigacao.md) depois da revisão das evidências.

Para separar chamadas e turnos, consulte os [eventos opcionais](eventos.md).

Antes de mobilizar modelos, consulte a [prontidão por cliente](prontidao.md).

Esta medição mostra onde e por que uma missão perdeu qualidade. Ela complementa o [observatório](observatorio.md) e o [orçamento de campanhas](medicoes.md). O painel de missões mede o produto. O andamento do projeto fica separado. As métricas permanentes das skills continuam no observatório principal.

## Registro versionado

Cada arquivo JSON descreve uma tentativa de um agente com o esquema `qa-mission/1`. O [contrato TypeScript](../../scripts/observatory/missions/types.ts) lista os campos: data, protocolo, SHA, pacote, cliente, modelo, esforço solicitado e observado, configuração, produto sintético, entrega, família anonimizada, missão, braço, par, tentativa, agente e papel. O papel `operator` compõe o custo da missão. `judge` e `preparation` ficam em colunas próprias.

As etapas seguem esta ordem: interpretação, planejamento, execução, observação, relato, material entregue ao juiz e decisão do juiz. Cada etapa registra objetivo, permissão, ação efetiva, prova referenciada, resultado, duração, consumo e falhas. A prova é uma referência, nunca o conteúdo.

Um valor ausente nunca vira zero. Use um número para medições, inclusive `0`, ou uma das razões abaixo.

| Valor | Leitura |
| --- | --- |
| `not-measured` | O dado existia, mas não foi coletado. Soma e razão ficam indefinidas. |
| `technical-failure` | A coleta ou a etapa falhou por motivo técnico. Soma e razão ficam indefinidas. |
| `not-applicable` | O dado não se aplica ao registro. Ele não entra na soma. |

Informe entrada nova sem cache. Cache lido e cache gravado ficam em campos separados, sem dupla contagem. Informe tempo humano, intervenções e custo do cliente em um único registro por tentativa e use `not-applicable` nos demais.

## Comandos

Os registros privados ficam em `artifacts/measurements/missions/`, fora da distribuição. Use apenas identificadores sintéticos ou anonimizados.

```sh
npm run measure -- missions import artifacts/missoes.json
npm run measure -- missions legacy evals/results/operacao-20261218.md
npm run measure -- missions report
npm run measure -- missions dashboard
```

O comando `import` aceita um registro ou uma lista. Uma reimportação idêntica é contada em `duplicates` e não cria arquivo. Um conteúdo diferente para a mesma tentativa é recusado antes de qualquer gravação. Registre uma nova tentativa. Arquivos com esquema desconhecido aparecem em `incompatible`, separados das séries.

O comando `dashboard` grava `artifacts/observatory/missions.html`. O `npm run skills:dashboard` também gera esse painel quando a pasta de missões existe.

## Leitura do painel

A primeira divergência observável é a primeira etapa com `fail` ou `technical-failure`. As etapas seguintes aparecem como afetadas. A causa fica incerta quando uma etapa anterior falta ou não foi medida, quando a divergência não tem prova, quando é falha técnica ou quando só o juiz divergiu. No último caso, o recorte entregue ao juiz pode explicar a falha.

Tokens por missão correta com prova somam todas as tentativas e agentes operadores do braço. O total é dividido pelas missões cuja última tentativa foi julgada correta com prova. Sem nenhum acerto, o painel mostra o total e zero sucessos. Com contador ausente, a razão fica indefinida e a série não permite alegar economia. Uma missão abandonada conserva o custo e não conta como acerto.

Cada versão mostra denominador, regressões e ganhos em relação à versão anterior da mesma série, tempo mediano, tempo humano, intervenções, custo do cliente e a próxima ação. Uma mudança de protocolo, cliente, modelo, esforço, configuração, produto, entrega ou conjunto de missões e pares abre outra série. Use um identificador de missão único em cada versão da série. Reutilizá-lo em famílias ou pares distintos torna o registro ambíguo. O campo de modelo identifica a configuração avaliada em todos os papéis. Identifique outro avaliador no campo de agente.

## Histórico legado

O comando `legacy` lê somente a tabela de um resultado publicado. Ele não cria pares, tentativas ou etapas. Para o [EXP-0008](../../evals/experiments/EXP-0008.md), reproduz 12/12 vereditos compatíveis, 11/12 com prova e 1/2 lacunas. A decisão é manter a referência, porque a interpretação e as lacunas ficaram abaixo dos mínimos. O resumo não basta para aprovar uma troca quando faltam critérios de prontidão. Os ganhos líquidos por par aparecem só no texto e ficam como `not-measured`. A reimportação do mesmo arquivo é ignorada.

## Limites

O registro não verifica sozinho as provas referenciadas nem o veredito do juiz. O esquema legado é aceito pelo identificador e pela lista de indicadores, sem revalidar cada critério. A ação recomendada é uma regra simples sobre medições ausentes, regressões e primeiras falhas. Ela não substitui a análise da missão.

O histórico compara por data. Na mesma data, a referência (reference ou A) vem antes das outras variantes. A seguir, o nome do braço e a versão desempatam em ordem lexical. Informe a data real e use identificadores estáveis. O legado não demonstra sozinho todos os critérios para adoção. Sem registro do operador em qualquer tentativa, consumo total e razão são desconhecidos. A mediana usa a soma das durações dos operadores por missão. O diagnóstico inclui operador e julgamento. A preparação só contribui para o custo separado. O abandono do operador ou juiz prevalece sobre um veredito positivo na mesma tentativa. Use um único escritor por histórico. A versão anterior pode ser de outro braço. Uma medição incompleta tem prioridade na ação sugerida e mantém as regressões conhecidas na lista. Um registro inválido interrompe o comando com erro e substitui o painel de missões por um aviso. Corrija a origem a partir de uma cópia íntegra antes de comparar.

A decisão do importador histórico usa os critérios do EXP-0008. Aplique-a somente a esse protocolo. Um contador de tokens ou duração do operador sem valor numérico suspende a comparação econômica, inclusive se for marcado como não aplicável. Informe zero apenas quando medido.

Somente o juiz registra material e decisão do juiz. O operador e a preparação usam as cinco etapas anteriores. A preparação não substitui o registro do operador. Compare custos somente depois de conferir se as listas de missões coincidem. Uma missão ausente cria outra série.

## Comparar com uma referência fixa

Para uma campanha com B como base, use `npm run measure -- missions report B` e `npm run measure -- missions dashboard B`. Uma referência ausente ou ambígua suspende essa comparação e o painel informa a limitação. Sem argumento vale a comparação adjacente. Uma regeneração sem argumento volta ao modo adjacente. O esforço observado também separa séries. Confira o braço indicado antes de interpretar as mudanças.

A visão por família expõe objetivo, ação, identificador da prova, primeira divergência, custos e decisões por tentativa. Em caso de sucesso mostra a última etapa do operador com prova referenciada. Os dados fornecidos continuam sob responsabilidade do experimento. Siga o [guia de avaliadores](avaliadores.md) para conhecer o lote e as verificações externas.
