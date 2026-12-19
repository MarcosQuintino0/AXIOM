# Triagem após o fechamento

Após o fechamento, use [qa-evoluir](../../engineering-skills/qa-evoluir/SKILL.md). O comando `learn` aceita incidente externo, achado ou experimento e cria um rascunho rastreável, por exemplo:

```json
{"external":"INC-31","category":"assertion","observation":"O teste concluiu sem conferir o resultado persistido","evidence":"Revisão independente do caso INC-31"}
```

As categorias são context, missing, priority, assertion, execution, review e budget. Em lugar de external use run ou finding para referenciar evidências locais. A estratégia proposta é genérica. O operador revê a proposta, cria uma candidata separada e congela as duas versões. O sistema não altera as skills automaticamente. Uma reversão consiste em voltar a usar a revisão Git anterior.

`evaluate` exige proposal com o identificador da proposta, baseline e candidate com SHA-256 distintos e cases contendo os pares adjudicados. Cada par usa o formato ilustrativo abaixo. Exemplos fictícios servem somente para validar o formato.

```json
{"id":"case1","family":"fluxoA","truth":["defeito1"],"split":"holdout","sameBudget":true,"independentReview":true,"evidence":"registro de revisão assinado pelo operador","before":{"session":"s1","blind":true,"detected":[],"falsePositives":0,"errors":0,"tokens":1500,"durationMs":10000},"after":{"session":"s2","blind":true,"detected":["defeito1"],"falsePositives":0,"errors":0,"tokens":1600,"durationMs":11000}}
```

A avaliação recebe os vereditos do operador. Os campos blind e independentReview são declarações, não comprovam isolamento por conta própria. Valide os lacres no laboratório. Casos com descoberta extra em uma referência devem ser julgados e a expectativa atualizada simetricamente antes da contagem. Não envie gabaritos ao investigador.

Como regra inicial de triagem adotamos dez pares, dois controles e duas famílias. A avaliação bloqueia perda de achados, novos falsos positivos por caso, aumento dos erros ou ausência de ganho. Um ganho apenas de eficiência não pode piorar a outra métrica de custo. O resultado favorável apenas habilita revisão. Esses limites não estabelecem significância estatística. O histórico local encadeia hashes em .qa/improvements.json. Não há promoção para produção.
