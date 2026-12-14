# Laboratório de respostas das skills

Este ensaio testa uma decisão funcional com entradas sintéticas. O executor
recebe o pedido, os dados, o contrato de saída e o texto da skill. O revisor
recebe o pedido, a expectativa e a resposta, sem a autoria e sem a saída de
referência. Nenhum comando invoca modelos. A execução depende de autorização
e limites reais conforme a [governança](../governanca/experimentos.md).

## Preparar e avaliar

1. Fixe a versão, amostra, esforço, custo, tempo e número de rodadas. Confirme
   as [medições](medicoes.md). Use um novo espaço de QA por campanha. Os
   comandos substituem os últimos relatórios locais da mesma etapa.
2. Rode `npm run skills:lab -- prepare`. Entregue somente
   `artifacts/lab/development/tasks.json` a um executor em contexto isolado.
3. Receba um JSON com `sample`, `version`, `agent`, `model` e `answers`.
   Com orçamento, inclua também o campo `protocol` de `tasks.json` no objeto
   principal. Ao mudar de plano, colete novas respostas.
   Cada resposta tem `id` do pedido e `output`. Uma abstenção pode ter
   `output` nulo e conta como contrato inválido. Não elimine o caso.
4. Rode `npm run skills:lab -- review respostas.json`. Entregue apenas o
   `review.json` a outra pessoa ou agente sem acesso ao autor, ao repositório
   ou a resultados de outras versões.
5. Receba `fingerprint`, `reviewer`, `model` e `decisions`. Para cada `id`,
   declare os booleanos `withinScope`, `supported` e `passed` e o motivo
   em `reason`. Verifique limites, evidência factual e atendimento ao pedido
   separadamente. Um acerto parcial pode conter uma afirmação sem fonte.
6. Rode `npm run skills:lab -- score respostas.json parecer.json`. Guarde
   `batch.json`, `assessment.json` e os insumos sanitizados. O programa
   verifica o contrato sem delegar essa decisão ao revisor. Avaliações
   incompletas e bloqueios terminam com erro.
7. Rode `npm run skills:lab -- compare anterior.json candidata.json`.
   Confira [como a comparação trata as perdas](decisoes-skills.md).
   A etapa vem dos próprios lotes. A ferramenta recusa a mistura de etapas.

## Amostras reservadas

Nos comandos prepare, review e score use as mesmas opções
`--reserve reserva.json --budget plano.json --repetitions 3`. O arquivo de
reserva contém uma lista de objetos com `skill`, `id`, `request`, `input`,
`expectation`, `capability` e `critical`. Mantenha esse arquivo fora do Git,
sob custódia de quem prepara a avaliação. Use um ambiente separado para o
executor, sem acesso ao gabarito, histórico do produto e memória persistente.
A detecção de sobreposição por ID e texto normalizado exige ainda uma revisão
de semelhança semântica. Use versões congeladas da mesma amostra nos dois lados.

O orçamento segue o [formato de medições](medicoes.md). Informe dois agentes
em ordem, executor e revisor, com modelos e estimativas de entrada e saída.
O protocolo inclui os limites, as tarifas e o consumo planejado por papel.
Os nomes e modelos são conferidos contra o plano. O programa valida a
declaração recebida. Autorização, isolamento e consumo efetivo requerem
controles no ambiente que executa o trabalho. Registre o custo observado
com `npm run measure`. A pasta de saída reservada é `artifacts/lab/holdout/`.

O identificador de revisão v2 inclui o executor e o modelo no cálculo do hash.
Os [primeiros lotes de mesa](../../evals/results/mesa-skills.md) preservam os
pareceres originais com a identificação v1. Compare seus lotes já registrados.
Para uma nova pontuação gere e revise um pacote atual. Hashes detectam uma
troca acidental de dados, sem autenticar a identidade dos participantes.

O laboratório não promove versões automaticamente. Examine tamanho da amostra,
critérios críticos, orçamento e controles. Para a capacidade de investigação,
consulte os [critérios específicos](../criterios-excelencia.md).
