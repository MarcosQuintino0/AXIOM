# 0071 · Consulta ampliada e observação de entregas

Estado · Proposta · 2026-12-24

## Contexto

A busca pode trazer uma regra e deixar de fora uma definição ou a contestação
de seu resumo. Também precisamos saber o que a entrada por produto entregou
sem guardar o texto de missões. Uma decisão correta pode vir da leitura direta
do manual mesmo quando a busca falha.

## Decisão

Manter as ampliações opcionais e independentes da medição. Na visão autorizada
e vigente, usar vínculos explícitos, termos declarados no acervo e variações
locais. Pareceres e definições usam vagas e orçamento disponíveis. Preservar a
prioridade dos resultados já selecionados ao acrescentar esses apoios.
Bloquear equivalências refutadas ou com autoridade incerta também na busca
híbrida habitual. Informar a quantidade de declarações bloqueadas que
correspondem literalmente à consulta em `omitted.withheldTerms` quando positiva.

Ativar a observação automática apenas por processo. Separar entregas,
consultas manuais instrumentadas e leitura de fato. A saída automática
contém contagens e rótulos fixos ao lado da resposta normal da missão.
Não criar histórico, identificador de agente ou transmissão adicional.
Tratar a resposta normal como privada. O transporte compacto é opcional,
versionado e exige que o contexto possa ser reconstruído exatamente.

## Consequências

Impacto MINOR pela interface adicional. Consumidores do formato compacto
precisam reconhecer a versão indicada. A correção de autoridade pode retirar
resultados antes obtidos por uma equivalência contestada. Uma medição sem
registro de entrega permanece desconhecida. Para reverter o piloto, retirar
as opções e as variáveis descritas no [guia](../../engenharia/medicao-conhecimento.md).
A correção de autoridade continua ativa.

O [estudo](../../../evals/results/evolucao-conhecimento-2.md) mantém a meta
de 90% na amostra independente, separa custo de transporte de tokens e
exige nova validação antes de sugerir ativação geral.
