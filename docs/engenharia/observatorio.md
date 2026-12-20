# Observatório das skills

Consulte a [medição de missões](medicao-operacional.md) para investigar em qual etapa uma conclusão perdeu sustentação.

Para escolher uma tarefa, abra o [mapa de funcionalidades](../../README.md#mapa-de-funcionalidades).
O comando `npm run skills:dashboard` gera também `artifacts/observatory/funcionalidades.html`.
As jornadas e os pareceres são ilustrativos e independem do histórico de medições.

## Painel completo

Com Node 24, `npm ci` e [Chromium instalado](padroes.md), execute
`npm run dashboard` e abra `artifacts/dashboard/index.html`. O comando
executa o perfil completo de candidata e inclui os resultados dessa execução.
O arquivo é autônomo, funciona offline e pode ser aberto no celular.

A **Visão geral** da Órbita V4 mostra uma categoria de cada área. Selecione o cartão
para comparar todas as categorias da área, de 0 a 100%. Cada coluna mostra o resultado,
a contagem e o alvo. A marca amarela indica o mínimo ou o máximo exigido.
Um ponto na base indica zero medido. Um traço e a indicação de ausência identificam
uma categoria sem medição. Em telas estreitas, deslize o gráfico para ver as demais colunas.

Selecione uma coluna para ver a pergunta, o exemplo e a situação. **Ver gráfico individual**
abre os resultados disponíveis e as fontes. Alternativas avaliadas na mesma rodada
não formam uma série histórica. A simulação opcional usa dados fictícios e fica separada.
**Custo das missões** compara as 12 missões do EXP-0009, com custo do lote e tempo mediano.

## Painel técnico

Use **Painel técnico** para ver os controles do projeto e abrir **Metas de excelência**.
**Voltar à Órbita** retorna ao painel de resultados.
Compare o resultado com o alvo e abra os detalhes para conferir a conta, a amostra e a origem.
Uma meta proposta expressa uma intenção. Um critério congelado vale para o experimento indicado.
Por exemplo, zero oscilações em 98 tentativas ainda não completa uma amostra de 100.

- **Maturidade** separa as áreas. **Diagnóstico** ajuda a escolher o que investigar.
- **Laboratórios** distingue encontrar um documento de entregá-lo. **Experimentos**,
  **Evolução histórica** e **Comparar versões** indicam os limites das comparações.
- **Execuções e missões** e **Consumo e eficiência** separam campanhas locais e estudos publicados.
  Uma fonte alterada exige [nova conferência](../arquitetura/decisoes/0049-orbita.md).
- **Visão geral** mostra o que passou e o que precisa de revisão. Clique nos cartões
  para ver os detalhes. Uma contagem ausente aparece como traço.
- **Skills** reúne objetivos, exemplos, exercícios e medições. Um atalho de
  mudança abre a série que originou a comparação.
- **Engenharia** reúne versões registradas. O número histórico de testes
  corresponde à revisão indicada no gráfico.
- **Arquitetura** explica as pastas e permite pesquisar um arquivo e seguir
  suas dependências.
- **Qualidade** lista primeiro as falhas. Abra a linha para consultar o comando,
  o motivo da verificação e os avisos disponíveis.

A aprovação vale para a execução local. As verificações remotas e a revisão
independente continuam necessárias. O mapa de conhecimento de cada produto
continua separado para preservar o isolamento entre produtos.

A seção Qualidade soma a duração dos controles locais. Ela também exibe
os últimos cinco registros de [campanhas](medicoes.md) disponíveis no
checkout sem incluir identificadores de agentes ou chamados. Ausência de
telemetria aparece como dado indisponível. O gráfico de testes reflete os
marcos publicados em `evals/observatory/engineering.json`.

Os [exercícios de engenharia](../../evals/results/consolidacao-assistida.md)
medem decisões assistidas em ambiente de desenvolvimento. Consulte a origem
e o protocolo antes de interpretar qualquer resultado como desempenho geral.

## Somente skills e histórico

Execute `npm ci` em um checkout do repositório e depois `npm run skills:dashboard`.
Abra `artifacts/observatory/index.html` no navegador. O HTML escuro funciona
offline e pode ser lido sem servidor. No GitHub Actions, o trabalho Skills
anexa `qa-observatory` aos PRs por 30 dias. O JSON desse diretório traz a
projeção usada no relatório e os exemplos sintéticos. Revise o conteúdo antes
de compartilhar. Os registros duráveis estão em `evals/observatory/` no Git.

## Ler o painel

Selecione uma skill no catálogo. A aba Evolução separa as métricas pelo tipo de
avaliação, protocolo, modelo e tamanho de amostra. Consulte o número de casos e
a origem antes de interpretar a porcentagem. Duas alternativas avaliadas na
mesma rodada aparecem como comparação. Um dia com 5 acertos em 10 e outro com
8 em 10 significam +30 pontos percentuais quando as condições são equivalentes.
Esse exemplo só entra nos testes da interface. Quando um lote contém diversas
datas e alternativas avaliadas no mesmo dia, cada versão recebe sua própria
série temporal. Assim o painel evita uma evolução artificial entre variantes.

| Informação | Como interpretar |
| --- | --- |
| Perfil | Finalidade, limites, ferramentas e como lidar com informação ausente |
| Testes | Casos de desenvolvimento, respostas esperadas e verificações determinísticas atuais |
| Seleção | Um agente escolheu uma skill a partir de descrições. Isso independe de executar a tarefa |
| Resultado | Desempenho em uma avaliação documentada, com amostra e protocolo explícitos |
| Engenharia | Fotografias do repositório em versões específicas. Os números de lint da base foram medidos retrospectivamente com as regras do PR 5 |

Cada `skills/<nome>/contracts/` contém o perfil e os schemas JSON de uma
tarefa representativa. Os exemplos em `evals/skills/<nome>/cases.json` são
públicos para desenvolvimento. Eles não substituem os formatos da CLI nem
devem entrar em avaliações reservadas. O comando `npm run validar:skills`
verifica identificação, cenários, encaminhamentos e exemplos de entrada e
saída. Uma reprovação interrompe a geração do painel atualizado. Confira a
revisão e a data antes de usar um arquivo gerado anteriormente.

## Medir seleção sem mostrar as respostas ao agente

1. Use `npm run skills:exam -- prepare`. Entregue somente
   `artifacts/skills-exam/exercise.json` a um agente com contexto limpo.
   Peça uma escolha por pedido ou `none` quando nenhuma descrição servir.
2. Preencha uma cópia de `response-template.json` com as respostas observadas.
   Informe a data ISO, o modelo com o esforço conhecido e o caminho relativo
   para o resumo revisado da rodada em `evals/results/`. Preserve o identificador
   do catálogo e o protocolo gerado. Registre as tentativas inconclusivas.
3. Use `npm run skills:exam -- score artifacts/skills-exam/answers.json` após
   salvar a cópia nesse caminho. Respostas ausentes ou repetidas impedem a
   pontuação. Uma abstenção explícita ou escolha errada conta como erro.
4. Revise o resumo e `artifacts/skills-exam/measurements.json`. Inclua somente
   os agregados revisados em um novo JSON em `evals/observatory/history/` pelo
   fluxo de PR. Repita a geração do painel. Não substitua o histórico anterior.

O protocolo fixa os pedidos, tipos de caso e destinos esperados. A versão de
roteamento identifica o catálogo de descrições. Uma alteração só no corpo da
skill não muda esse identificador. Avaliações que executarem a skill precisam
identificar também sua revisão completa e as ferramentas disponíveis.

## Adicionar medições de comportamento e resultado

Siga o [protocolo experimental](../governanca/experimentos.md). Mantenha o
gabarito, conteúdo de clientes e gravações fora deste repositório.
Use [a rodada 50](../../evals/observatory/history/v9-50.json) como exemplo.
Cada linha é uma contagem de sucessos sobre oportunidades reais.

- A data identifica o dia da medição ou o encerramento documentado da rodada.
  No mesmo dia, preserve a ordem das alternativas no mesmo arquivo, referência
  primeiro. Evite interpretar propostas como versões instaladas.
- Use o mesmo identificador de protocolo apenas quando casos, regras de
  pontuação, orçamento, acesso, esforço e ambiente forem equivalentes.
  Registre alterações em uma nova série. A automação não confirma sozinha
  que duas campanhas cumpriram o protocolo declarado.
- Informe a versão, a métrica, o modelo, a categoria `contract`, `behavior` ou
  `outcome`, o total positivo, os acertos, uma nota e um arquivo Markdown
  existente em `docs/` ou `evals/results/`. Sem amostra, registre a lacuna no
  resumo e omita a medição.
- A comparação entre duas versões usa a diferença entre o primeiro e o último
  percentual da série. Consulte todos os pontos antes de decidir uma promoção.
  Resultados históricos pequenos não comprovam [excelência](../criterios-excelencia.md).

## Exportar uma rodada de mesa para o painel

O laboratório entrega a skill ao executor e o revisor confere o resultado.
O painel registra uma resposta de comportamento por oportunidade. Este
exercício não mede a escolha espontânea da skill nem a descoberta de bugs em
um produto. Para medir seleção, use o fluxo separado de `skills:exam`.

Na pontuação, informe a data e o caminho do resumo revisado. O arquivo Markdown
precisa existir em `docs/` ou `evals/results/`. Use o mesmo número de repetições,
reserva e orçamento da preparação. O comando a seguir ilustra uma quarta
rodada hipotética de desenvolvimento, com uma repetição.

```sh
npm run skills:lab -- score answers.json decisions.json --date 2026-12-15 --source evals/results/mesa-4.md --round 4
```

O comando grava `measurements.json` junto com o lote e a avaliação em
`artifacts/lab/development/` ou `artifacts/lab/holdout/`. Contém as contagens
por skill e a identificação da amostra, sem respostas, justificativas ou
identidades dos agentes. Uma resposta reprovada continua no denominador.
O código de saída da avaliação continua podendo indicar bloqueio mesmo com
o arquivo gerado. Lotes incompletos não dão origem a uma nova medição.
Sem as opções de publicação, a pontuação segue o fluxo anterior.

Confira as contagens e a origem. Pelo fluxo de PR, copie o arquivo gerado
sem editar suas linhas para um **novo** nome em `evals/observatory/history/`.
Preserve as rodadas anteriores. Execute `npm run skills:dashboard` para
atualizar o painel. Não copie respostas nem materiais reservados para o histórico.

### Sequência ou alternativas

- Use `round` apenas quando a ordem estiver documentada. É um inteiro positivo
  único por série, mesmo entre dias. A data pode se repetir, mas não pode
  retroceder. A ordem dos arquivos não define a sequência. O painel mostra o
  número da rodada junto à data e liga os pontos em ordem crescente.
- Se a medição representar uma alternativa, omita `--round`. No mesmo dia
  as alternativas aparecem em barras. Quando uma data tem múltiplas versões
  e há outros dias, cada versão fica na própria série. Medições sem número
  de rodada ficam separadas das numeradas.
- O campo `cohort` é o SHA-256 da etapa, da amostra completa, do protocolo
  e das definições das tarefas e repetições. Mudanças nesses dados separam
  as séries. O agrupamento também considera skill, métrica, tipo, modelo e
  denominador. Os dados históricos que não possuem esse campo continuam
  legíveis, sem agrupamento automático com lotes identificados.
- As [três rodadas de mesa](../../evals/results/mesa-skills.md) de 14/12
  têm ordem documentada. São três observações por skill, cada uma com um
  único caso. O [teste de continuidade](../../tests/contracts/lab-measurements.test.ts)
  acrescenta uma quarta rodada sintética em outra data e verifica se todas
  as curvas preservam os pontos intermediários. O painel publicado contém
  apenas as medições documentadas.

Para auditar o resultado anterior à medição e comparar por área, siga o [guia de avaliadores](avaliadores.md).
