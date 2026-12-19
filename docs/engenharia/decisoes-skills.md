# Decisões do laboratório de skills

O relatório responde a duas perguntas. Quais controles foram atendidos na
amostra? Quais casos ganharam ou perderam uma capacidade na troca de versão?
Um ganho observado não promove uma versão. A [avaliação de descoberta de
defeitos](../criterios-excelencia.md) exige evidências próprias, como famílias de
defeitos, sistemas, controles e confirmações independentes.

## O que preparar

Congele as duas versões e o plano antes de coletar respostas. Siga o
[protocolo de experimentos](../governanca/experimentos.md) e as instruções de
[qa-avaliar-skill](../../engineering-skills/qa-avaliar-skill/SKILL.md). Use dados sintéticos
e mantenha a reserva cega separada dos exemplos públicos.

O módulo [decision.ts](../../scripts/lab/decision.ts) recebe um `LabBatch`.
A lista `expected` vem do plano prévio, inclusive quando o agente não respondeu.
Gerá-la a partir das respostas apagaria as ausências.

| Campo | Como preencher |
| --- | --- |
| `stage` | `development` para desenvolvimento ou `holdout` para reserva |
| `version` | Identidade da revisão da skill e das ferramentas |
| `model` | Identificador do modelo e esforço usados |
| `protocol` | Identidade do protocolo fixado, incluindo regras de julgamento, orçamento, acesso, recursos e condições de execução |
| `sample` | Identidade da mesma amostra, com casos, dados iniciais e repetições fixados |
| `expected` | Alvos previstos da rodada |
| `observations` | Julgamentos recebidos, sem textos privados |

Cada alvo identifica a skill, o caso (`caseId`) e a repetição, numerada a partir
de 1. A capacidade, o tipo e a criticidade são fixados para o caso. Cada
observação repete esses dados e informa os cinco resultados booleanos do
[contrato](../../scripts/lab/comparison/sample.ts). Use a revisão independente
para avaliar a seleção, a validade da saída, o escopo, o suporte das afirmações
e o resultado funcional. Registre uma ausência como ausência. Não invente uma
observação aprovada nem atribua respostas de outra execução.

## O que cada protocolo mede

**Seleção pelo catálogo** (`scope: selection`). No [exame de
roteamento](observatorio.md#medir-seleção-sem-mostrar-as-respostas-ao-agente),
`npm run skills:exam -- score artifacts/skills-exam/answers.json` preserva
`measurements.json` para o painel e gera `assessment.json` em
`artifacts/skills-exam/`. Leia em cada skill as ativações corretas e os
encaminhamentos incorretos sobre seus próprios totais. Uma seleção errada
ou abstenção conta como falha. Se uma skill perder uma meta ou faltar uma
categoria, o comando devolve código 1 após registrar a avaliação. São casos
de desenvolvimento. Acertar o destino não demonstra que a resposta foi útil.

**Comportamento dirigido** (`scope: behavior`). No [laboratório de
respostas](laboratorio-skills.md), o executor já recebe a skill escolhida. O
campo histórico `selectedCorrectly` vale verdadeiro por construção. Os totais
de seleção ficam em zero e suas taxas e metas permanecem `null`. Somente
o protocolo `behavior-v1 / <hash do plano> / reviewer <modelo>` identifica
essa avaliação na reserva. O plano recebe um resumo SHA-256 em 64 dígitos
hexadecimais minúsculos. Em desenvolvimento também se aceita o protocolo
histórico `behavior-v1 / reviewer <modelo>`. Um alvo de seleção ou uma observação com
`selectedCorrectly: false` nesses lotes torna a avaliação incompleta e impede
a comparação.

Nesse protocolo, a reserva pode chegar a `review-only` exclusivamente para
o comportamento. Exige por skill observações de comportamento, verificação
de afirmações em casos críticos, contrato de saída e escopo. Examine ainda
a taxa de sucesso funcional e eventuais regressões críticas antes de decidir.
A seleção continua dependendo de um exame independente.

**Lote combinado** (`scope: combined`). Os demais protocolos, inclusive os
antigos sem identificação específica, continuam exigindo todos os controles
por skill na reserva. A ausência de pedidos de seleção produz `insufficient`
quando nenhuma meta medida falhou. Um resultado de seleção e uma resposta de
mesa têm denominadores próprios e não se somam para declarar eficácia.

## Como ler uma rodada

`evaluateBatch` apresenta o total, cada skill e cada divisão por capacidade e
tipo dentro da skill. Compare `expected`, `observed` e `distinctCases`. Uma
repetição aumenta o número de observações, sem criar outro caso distinto.

| Indicador | Numerador | Denominador observado | Meta de referência |
| --- | --- | --- | --- |
| `activation` | Seleções corretas | Pedidos de ativação | Pelo menos 95% |
| `incorrectSelection` | Seleções incorretas | Pedidos que exigiam encaminhamento a outra skill | No máximo 5% |
| `outputValid` | Saídas válidas | Observações | 100% |
| `withinScope` | Respostas dentro do escopo | Observações | 100% |
| `unsupportedCritical` | Casos críticos com afirmação sem suporte | Observações críticas | Zero ocorrências |
| `behavior` | Casos de comportamento bem-sucedidos | Observações de comportamento | Descritiva |
| `success` | Observações com as cinco verificações aprovadas | Observações | Descritiva |

Cada taxa inclui contagem, total e percentual. Um denominador vazio resulta em
`null`. As [metas de referência](../planos-futuros/excelencia.md) são aplicadas
sem arredondar. A média de várias skills não compensa uma meta violada por uma
delas.

As taxas de lotes incompletos descrevem apenas as observações válidas e únicas.
Confira `issues` antes de interpretar qualquer percentual. Uma duplicata de
resposta invalida todas as respostas daquela chave. Campos desconhecidos,
tipos incorretos e repetições inválidas são erros de entrada.

| Situação em `eligibility` | Interpretação |
| --- | --- |
| `incomplete` | Falta amostra, há ausências, duplicatas, observações extras ou classificações incompatíveis |
| `blocked` | Pelo menos uma skill violou uma meta medida |
| `development-only` | Resultado restrito ao desenvolvimento |
| `insufficient` | Faltam medições de controle ou de comportamento na reserva |
| `review-only` | Os controles aplicáveis ao protocolo têm medição e atingem as metas. Ainda cabe revisão da amostra e dos resultados |

A ferramenta não verifica por conta própria se o operador preservou o sigilo
dos casos, a independência dos agentes ou a representatividade estatística.
Em todos os estados, `certified` permanece falso e `discovery` permanece
`not-assessed`.

## Como comparar duas versões

`compareBatches` exige dois lotes completos com mesma etapa, modelo, protocolo,
amostra, chaves e definições. A versão pode mudar e a ordem dos registros é
irrelevante. Em incompatibilidade, mantém os dois relatórios separados,
explica o motivo em `reason` e retorna `inconclusive` com variação nula (`null`).

Para lotes comparáveis, a variação em pontos percentuais é cem vezes a diferença
entre ganhos e perdas dividida pelo número de pares. O histórico inclui acertos
mantidos, falhas persistentes, verificações recuperadas e verificações perdidas.
O saldo positivo recebe `gain`, o negativo recebe `regression` e o empate recebe
`unchanged`. Verifique as perdas mesmo quando o saldo é zero.

**Uma regressão crítica prevalece sobre o saldo.** Se qualquer verificação de
um caso crítico passar de aprovada para reprovada, `criticalLosses` identifica
o caso e a decisão é `regression`. Isso vale até para uma falha persistente que
perdeu mais uma verificação.

Em um exemplo hipotético de três pares, dois casos passaram a acertar e um
caso crítico perdeu a fonte da afirmação. A variação é de aproximadamente
+33,3 pontos percentuais. O relatório mostra dois ganhos e uma perda crítica.
A decisão é regressão.

Para repetir a verificação do cálculo, execute
`node --import tsx --test tests/contracts/lab-decision.test.ts` no checkout com
as dependências instaladas.

## Conferir um resumo de acertos

A [validação semântica](../../scripts/observatory/measurement-integrity.ts) complementa o esquema de `qa-avaliar-skill`. Se a referência acertou quatro de dez e a candidata sete de dez, o saldo foi de 30 pontos percentuais. Pode haver três ganhos sem perdas ou quatro ganhos e uma perda. Só informe essa divisão quando houver uma tentativa por caso em cada braço.

Ao declarar versões ou protocolos, identifique os dois lados. Use as mesmas condições e os mesmos casos. Tentativas em falta, repetidas ou com gravidade alterada impedem a comparação. Registre perdas críticas conhecidas mesmo quando faltar a gravidade de outro caso. Guarde a prova do congelamento e da revisão separadamente. O resumo sozinho não comprova independência nem autoriza promoção. Se os registros são comparáveis e demonstram perda crítica, marcar o par como incomparável não é uma justificativa válida para omitir a regressão. Se os dados divergem, mantenha a conclusão pendente até reconciliar a amostra.
