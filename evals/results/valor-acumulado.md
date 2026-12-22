# Descoberta e custo de investigar dez entregas

[Desenho e limites](../baselines/valor-acumulado.md) · [Reproduzir o placar](../../docs/engenharia/valor-investigacao.md)

## Decisão

Manter a investigação livre como ponto de partida. Não ligar automaticamente as sugestões ou os filtros experimentais. A contribuição incorporada é uma calculadora interna para comparar controles justos. O registro de conhecimento continua disponível sob demanda. Os programas de exploração e interpretação destes ensaios pertencem ao laboratório.

## O que a IA procurou sem histórico

Em cada rodada, três pares de versões sintéticas, seis missões e duas repetições. O denominador de causas distintas é 12. O de oportunidades é 24, pois mede se a causa foi encontrada nas duas repetições. Críticos são 12 dessas oportunidades. As reservas são distintas entre rodadas. As versões compartilham um contrato. O Sonnet 5.6 medium escolheu os roteiros. Um executor verificou os efeitos, outro processo repetiu a execução. Nenhum alarme falso observado nestas três rodadas. Todos os alertas foram reproduzidos.

| Estudo e método | Roteiros por plano | Causas | Oportunidades | Críticos | Alertas | Tokens | Segundos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [40](../experiments/EXP-0040.md) · Prompt profissional | 12 | 9 | 13 | 8 | 17 | 68.874 | 116,88 |
| 40 · Sugestões antes da escolha | 12 | 6 | 11 | 9 | 13 | 81.334 | 154,22 |
| [42](../experiments/EXP-0042.md) · Plano livre | 12 | 9 | 15 | 8 | 18 | 67.217 | 113,18 |
| 42 · Mais script profissional | 24 | 12 | 23 | 12 | 46 | 67.217 | 113,34 |
| 42 · Mais complemento proposto | 24 | 12 | 21 | 11 | 39 | 67.217 | 113,77 |
| [43](../experiments/EXP-0043.md) · Plano livre | 12 | 9 | 14 | 8 | 16 | 68.585 | 120,82 |
| 43 · Mais script profissional | 24 | 12 | 22 | 12 | 44 | 68.585 | 120,96 |
| 43 · Mesmo script na candidata | 24 | 12 | 22 | 12 | 44 | 68.585 | 120,97 |

No EXP-0040 o grupo assistido perdeu três causas exclusivas do controle e não acrescentou nenhuma. O custo estimado passou de US$ 0,17347 para US$ 0,260895. No EXP-0042 o complemento proposto perdeu uma oportunidade crítica, embora tenha coberto todas as causas ao juntar as duas repetições. Gerar os complementos custou 581 ms na candidata e 143 ms no script profissional. Os planos dos estudos 42 e 43 foram pagos uma vez por estudo e reutilizados sem alteração em cada comparação, respectivamente US$ 0,15404 e US$ 0,16778.

No EXP-0043 os dois grupos usaram o mesmo complemento por desenho. A diferença entre 9 e 12 causas mede o efeito de executar o dobro de roteiros com esse complemento. Não há evidência de superioridade frente a um profissional com o mesmo script. O tempo de exercício do simulador não prevê o custo de dobrar ações em um navegador.

## O que mudou ao guardar regras

No [EXP-0041](../experiments/EXP-0041.md), cada grupo enfrentou quatro produtos por dez entregas com seis regras por produto. A unidade é uma causa distinta em 16, com 32 ocorrências das quais 16 críticas. O preço abaixo é uma estimativa em dólares da CLI com cache. Tempo é a soma do tempo técnico dos processos, incluindo persistência, verificação e reprodução. Há variação entre chamadas e concorrência entre tarefas. A conta não inclui a construção dos scripts, revisão final dos pesquisadores ou trabalho humano.

| Primeira amostra | Causas | Ocorrências | Críticas | Alarmes falsos | Chamadas | Tokens | Segundos | US$ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Consultar a IA sempre | 16 | 32 | 16 | 0 | 40 | 186.689 | 227,01 | 0,24491 |
| Notas com texto idêntico | 16 | 32 | 16 | 0 | 24 | 101.486 | 122,25 | 0,10474 |
| Script profissional | 15 | 30 | 14 | 12 | 0 | 0 | 9,24 | 0 |
| Candidata com memória | 15 | 30 | 14 | 18 | 11 | 45.844 | 61,93 | 0,04923 |

Os dois filtros confundiram “superior” com “igual ou superior”. Com um limite de 100, por exemplo, verificar apenas 50 e 150 permite errar o valor de 100. O erro propagou-se em sete interpretações no script e dez na candidata. Reproduzir um erro de expectativa não confirma um defeito. A primeira avaliação com o EXP-0040 atingiu [7/12](../baselines/valor-inicial.json) contra o controle completo com notas literais e sofreu veto de qualidade.

Aplicamos uma restrição comum aos dois filtros e pedimos revisão à IA em caso de dúvida. Usamos a primeira massa apenas no desenvolvimento da correção. No reteste, quatro produtos inéditos. Os cinco métodos acertaram as 240 regras, cobriram 16 causas, 32 ocorrências e 16 oportunidades críticas, com 48 alertas confirmados e reproduzidos e nenhum alarme falso por método.

| Reteste | Chamadas | Tokens | Segundos | US$ |
| --- | ---: | ---: | ---: | ---: |
| Mesmo interpretador sem histórico | 40 | 180.781 | 211,84 | 0,18200 |
| Notas com texto idêntico | 24 | 102.836 | 125,94 | 0,11780 |
| Script profissional corrigido | 9 | 38.083 | 50,47 | 0,03034 |
| Interpretador da candidata com notas | 13 | 55.181 | 69,28 | 0,02614 |
| Interpretador da candidata com registro versionado | 13 | 55.254 | 72,74 | 0,05101 |

O histórico reduziu tokens em 69,4% e tempo em 65,7% frente à releitura. Com notas e com registro versionado, o mesmo interpretador fez 13 chamadas. O script profissional precisou de nove. Contra ele, a candidata consumiu 45,1% mais tokens e 44,1% mais tempo. A segunda entrega custou zero tokens e 1,027 s com registro, zero tokens e 0,905 s com o script, 16.625 tokens e 19,28 s com notas literais. Preço depende do cache e não é proporcional ao total de tokens.

A candidata reconferiu 216 chaves. A abertura e preparação consumiram cerca de 1,31 s e a gravação com conferência 0,28 s. Ao final, 200.920 bytes para registro histórico e 4.139 para notas com apenas a última revisão. A diferença de retenção impede concluir que as notas substituem a rastreabilidade do registro.

Com a descoberta do EXP-0042, o reteste somou [10/12](../baselines/valor-literal.json) contra notas literais e 4/12 contra o [script profissional](../baselines/valor-reteste.json). Ambos sofrem o veto pelo crítico perdido na descoberta. O tempo humano ficou sem medição em todas as séries e o empate em zero tokens não é economia.

## Transferência entre chaves do mesmo produto

No EXP-0043, outra amostra com quatro produtos, mesma estrutura de entregas e mudanças de redação entre chaves. Quatro estratégias, todas com 240 interpretações corretas, 16 causas, 32 ocorrências, 16 críticas, 48 alertas reproduzidos e confirmados, zero falsos positivos e zero regras ausentes. A candidata reconferiu 216 chaves sem tornar propostas confiáveis.

| Método | Consultas à IA | Tokens na 2ª | Tempo na 2ª | Tokens totais | Segundos totais | US$ | Metas da candidata contra o método |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Script anterior por chave](../baselines/valor-por-chave.json) | 23 | 16.756 | 18,779 s | 97.156 | 117,68 | 0,08336 | 11/12 |
| [Transferência com notas](../baselines/valor-notas.json) | 11 | 0 | 0,977 s | 46.116 | 58,64 | 0,03263 | 6/12 |
| [Script independente com histórico completo](../baselines/valor-acumulado.json) | 0 | 0 | 0,969 s | 0 | 9,47 | 0 | **5/12** |
| Transferência com registro versionado | 11 | 0 | 1,120 s | 46.191 | 60,94 | 0,01770 | Referência para a coluna anterior |

Quando a estrutura da frase reaparece em outra chave, a candidata tenta recuperar o papel dos números e conferir os exemplos. Com o script anterior, 38 regras foram encaminhadas ao modelo. Com transferência, foram 17. Contra aquele script a candidata poupou 52,5% dos tokens, 48,2% do tempo e aproximadamente 79% do preço estimado. Na segunda entrega a redução foi de 100% dos tokens e 94% do tempo. A mesma estratégia com notas obteve as mesmas 11 chamadas e terminou 2,31 s antes. O preço menor da candidata nesse par não demonstra economia estável devido ao cache.

O script independente resolveu todas as regras sem chamar o modelo durante as entregas. Ele cruza os exemplos com possíveis funções dos números, confere as notas e interpreta operadores de comparação. Foi escrito para a classe de regras do experimento, sem acesso à reserva. O custo de escrever e manter esse script não foi medido. Zero tokens aqui se refere à execução da continuidade, não ao desenvolvimento ou à exploração livre.

O melhor controle completo foi esse script. A candidata atingiu as cinco metas de qualidade. Perdeu em tempo na segunda entrega, tokens e preço acumulados, equilíbrio e tempo total. A economia de tokens na segunda foi indeterminada pelo empate em zero. A economia de trabalho humano ficou sem evidência. Não atingiu 11 de 12. O resultado aritmético de 11/12 frente ao script anterior é uma análise de sensibilidade. Não substitui a comparação principal.

Nessa classe de problemas não há como reduzir em 30% o preço e os tokens de um controle que já gasta zero. Não repetir a mesma amostra buscando um percentual. Para reabrir, medir tarefas que exigem recuperar decisões, lidar com regras não estruturadas e manter o script diante de mudanças reais de contrato, com histórico equivalente nos controles. Usar novas reservas. Avaliar separadamente o trabalho de profissionais humanos.

## Auditoria e limites

A calculadora aceita cada um dos arquivos JSON vinculados à tabela pela entrada padrão. Os totais são somas das entregas arredondadas individualmente em milissegundos e milionésimos de dólar. As tabelas usam o total antes desse arredondamento. O repositório permite conferir a aritmética, não reconstruir as provas privadas. A referência de qualidade de descoberta e os custos de continuidade são trilhas separadas. A comparação de custos em dez entregas não mede o custo de investigar um produto inteiro.

Em Windows com Node 24.11.1, os registros da CLI de 267 consultas de campo e duas orquestrações Opus 5.6 somaram 1.610.137 tokens incluindo cache e US$ 3,21 estimados. Esse total não inclui o trabalho do Codex nem representa uma fatura. As três rodadas começaram após 9.000 comparações saudáveis cada. No EXP-0040 o primeiro congelamento foi refeito antes das consultas porque o autor ainda concluía a massa. Os demais registros abaixo correspondem aos arquivos conferidos após a apuração.

| Série | Prefixo SHA-256 dos insumos | Prefixo SHA-256 das decisões |
| --- | --- | --- |
| 40 | 62567bed5e7165aa | e4fb5222fe5d9012 |
| 41 | e177fde416362814 | 22224ef09fd8a83b |
| 42 | 58d5e30311f81e1b | 07ae35ca645eb9c1 |
| Reteste 41 | 556ca99a4873901a | 22b80318a5305cad |
| 43 descoberta | 344c2ebe37f714f0 | 6b59a78a3297c06d |
| 43 continuidade | e3aa6f32479759c4 | cea51fcf8571c461 |

Cenários sintéticos com defeitos inseridos e sem comparação humana. Não extrapolar para sistemas arbitrários, outros modelos, clientes ou configurações de cache. Os experimentos não qualificam o pacote completo nem alteram o estado de campanhas anteriores.
