# EXP-0004 · Limite e categoria no mesmo plano

[Hipótese congelada](../experiments/EXP-0004.md) · [Resultado anterior](cenarios-1.md) · [Instruções da ferramenta](../../docs/engenharia/cenarios.md)

Em 14/12/2026 reservamos ensino, cooperativa e hospedagem. Cada grupo recebeu 72 textos curtos por produto, inclusive versões antigas e materiais não normativos. Usamos 12 sessões novas de GPT-6.2 Sol High e duas repetições em ordem alternada. Cada agente escolheu três entre dez entradas de cada operação. O operador reexecutou os planos fechados. Um revisor GPT-6.2 Sol XHigh conferiu as previsões sem rótulos dos métodos.

| Modalidade | Oportunidades | Alvos distintos | Críticos | Controles conformes | Caracteres médios da ficha |
| --- | --- | --- | --- | --- | --- |
| Documentação original | 18/18 | 9/9 | 6/6 | 6/6 | 6.867 |
| Base e trio sugerido | 18/18 | 9/9 | 6/6 | 6/6 | 7.477 |

As duas rodadas terminaram com nove acertos de nove por método. Todos os agentes escolheram os mesmos trios em cada operação, com variação na ordem. Em cada método foram 24 trios com duas comparações distintas e nenhuma divergência sem controle. A seleção alcançou 36 das 120 entradas e nove dos 13 pontos divergentes. Em ensino não testou material eletrônico com cinco livros. Em agro faltou o externo com 31 ou 40 sacas. Em hospedagem faltou a suíte com idade zero. Esses pontos são manifestações adicionais de defeitos detectados. Foram 144 execuções, 108 conformes e 36 divergentes. Nenhuma previsão falsa ou missão substituída.

A janela da preparação ao registro dos planos foi de aproximadamente 101 s, com esperas. O cálculo inicial das métricas conservava a validação de 24 planos do ensaio anterior. Corrigimos o tamanho esperado para os 12 registrados no protocolo antes de apurar o placar. Os planos permaneceram os mesmos. Tempo individual, tokens e custo sem medição.

O ganho sobre a leitura direta foi zero. O orçamento e os produtos mudaram entre os dois experimentos. Não atribuir à técnica a diferença entre as taxas dos ensaios. O conjunto pequeno e a presença de regras explícitas não permitem afirmar excelência em descoberta aberta. Manter o gerador experimental, sem ativação padrão.

## Repetição e revisão

Cada pacote privado contém manifesto, protocolo, fichas, ordem, simulador, planos normalizados e recálculo independente da API de modelos com `node recalcular.mjs`. O recálculo reproduz resultados dos planos registrados, não uma nova amostragem dos agentes. A auditoria adicional de 6.560 tabelas ternárias sobre três fatores binários verificou que o modo compartilhado encontrou todos os 4.180 casos com dois contrastes possíveis e não propôs trio nos outros 2.380. Essa verificação é funcional e não soma defeitos ao placar.
