# Como avaliar a investigação funcional

A pergunta principal é quantos defeitos a skill encontra em casos que não orientaram seu desenvolvimento. Use dois níveis de avaliação.

| Decisão | Evidência necessária |
|---|---|
| Vale revisar a mudança? | A [triagem de propostas com evaluate](equipe.md) compara versões em pares. Um resultado favorável permite revisão humana. |
| Há evidência de excelência? | A [proposta da V4](validacao-v4.md) exige uma amostra ampla, revisão independente e metas de descoberta, qualidade e generalização. |

As metas são referências internas. A CLI não certifica excelência. A [campanha V6](validacao-v6.md) encontrou quatro dos 13 alvos distintos, todos inseridos. Os nove alvos históricos ficaram sem confirmação em 15 oportunidades. Os relatos adicionais aceitos merecem análise própria, sem substituir os alvos perdidos.

## Antes de comparar

1. Separe os casos usados para melhorar a skill dos casos reservados. Agrupe variantes que exercitam o mesmo defeito. Registre origem, gravidade e critérios de acerto antes da rodada.
2. Para avaliar excelência, use ao menos **100 famílias de defeitos em cinco sistemas, dez controles e três investigações independentes por alvo**. Identifique quais sistemas ficaram inteiramente fora do desenvolvimento.
3. Congele cada versão da skill, incluindo instruções e ferramentas. Em cada par, mantenha a mesma aplicação, massa inicial, missão, acesso, modelo, esforço e orçamento. Alterne a ordem das versões e inicie cada sessão com contexto limpo.
4. Separe exploração aberta de reprodução com sintoma informado. Quando o pedido muda, apresente a comparação como efeito do tipo de missão. Siga o [protocolo do laboratório](laboratorio.md) para preservar o gabarito e revisar os relatos.

## Metas e forma de contagem

Os percentuais vêm da V4. As definições de cálculo abaixo são uma proposta para as próximas rodadas. Fixe-as antes de abrir os resultados e preserve os critérios originais dos relatórios históricos.

| Indicador | Meta | Cálculo proposto por versão da skill |
|---|---:|---|
| Detecção geral | ≥ 90% | Oportunidades com acerto exato dividido pelo total de oportunidades elegíveis com defeito. |
| Detecção histórica | ≥ 85% | Mesmo cálculo, restrito aos defeitos de revisões reais. |
| Detecção de críticos | 100% | Mesmo cálculo, restrito aos alvos classificados como críticos antes da rodada. |
| Precisão | ≥ 98% | Relatos confirmados divididos pelos confirmados mais refutados, após separar duplicatas. |
| Reprodução | ≥ 98% | Relatos reproduzidos de forma independente divididos por todos os relatos distintos encaminhados para reprodução, incluindo tentativas inconclusivas. |
| Inconclusivos | ≤ 2% | Relatos inconclusivos divididos pelo total de relatos avaliados após separar duplicatas. |
| Estabilidade | ≥ 90% | Alvos encontrados em todas as repetições previstas divididos pelos alvos elegíveis da rodada. |
| Transferência | ≥ 90% | Detecção nas oportunidades de sistemas reservados que não participaram do desenvolvimento. |

Uma **oportunidade** é um alvo elegível em uma sessão. Um mesmo alvo encontrado em duas de três sessões representa dois acertos em três oportunidades e um alvo distinto encontrado. Mostre as duas contagens. Esse alvo ainda falhou no critério de estabilidade. Uma reexecução para confirmar o relato não cria nova oportunidade de descoberta.

Registre também os controles com alertas indevidos. Um controle é livre do defeito escolhido e pode revelar outro problema. Separe acertos exatos, achados adicionais, duplicatas, refutações e inconclusivos. Não deduza causas distintas apenas pela quantidade de sintomas.

## Relatório antes e depois

- Mostre os números brutos e as taxas de cada versão, com ganhos e perdas nos mesmos pares. Apresente separadamente defeitos históricos e inseridos, críticos, controles e tipos de missão.
- Registre falhas de preparo, erros técnicos, asserções interrompidas, exclusões justificadas, tempo e tokens com a parcela em cache. Preserve as sessões sem achados. Quando faltar um grupo ou denominador, marque **sem dados** e deixe a meta pendente.
- Para cada alvo perdido, identifique a primeira lacuna sustentada pelos registros. Verifique se faltou contexto, cenário, prioridade, asserção, execução, revisão ou orçamento. Se a evidência não distinguir as causas, registre a incerteza.
- Informe quem revisou, quais casos foram reproduzidos e quais limitações permanecem. Uma queda em erros técnicos ou custo pode ser útil mesmo quando a descoberta permanece igual. Declare o ganho específico e mantenha a decisão de promoção separada.
