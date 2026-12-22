# Comandos de sessão

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

## Conferir o plano

`preflight` recebe o mesmo JSON de `run`. Expande tabelas, confere referências e mostra os passos, o saldo projetado e `canRepeat`. Essa última estimativa considera apenas passos e tentativas. O comando registra a consulta no histórico sem abrir navegador, reservar ensaio ou atestar que as ações funcionam na aplicação. A execução revalida o saldo.

Para `text` simples use a referência direta, sem caminho. Em `press` indique o alvo. Em uma consulta concluída, combine `contains` e `notContains` para conferir inclusão e exclusão na mesma leitura. Se usar `eventuallyMs` com exclusão, aguarde o fim da janela e comprove também a conclusão da operação.

Em `samples`, cada linha pode ter seu próprio `path`. Sem caminho geral, informe um por linha. O lote usa POST e exige de 2 a 20 cálculos independentes. Se faltar o campo esperado em várias recusas 400 ou 422, `refusedSamples` aponta linhas para revisão. Preserve o controle e confira o formato da chamada. Um status por si só não comprova defeito. Em `close`, use um único ID em `run` por achado e cite os controles em `observed`.

## Escolher o próximo teste

- Use `map` com `matrix.focus` para informar três nomes distintos de fatores cuja combinação afeta uma decisão. A matriz prioriza trios viáveis ausentes em `tried` e desempata por pares novos. `gain` conta só pares. `newTriple` indica novidade no trio. Uma sugestão não prova execução.
- Em exploração aberta, `guidance.challenge` aponta leituras compatíveis com resposta constante ou cópia de uma entrada. `guidance.interaction` pode sugerir uma opção omitida ou explícita combinada com outra variação. Confira a regra antes de experimentar.
- Use nomes de estado consistentes em `flow.from` e `flow.to`. Em `journey`, compare a sequência de riscos em `via` com `direct` ou com o estado inicial se `kind` for `return`. Confira o efeito na próxima operação indicada por `consumer`, quando existir. Verifique que as entidades e precondições permitem a comparação.

- Em uma pista de código, `definition.line` indica uma provável declaração e `definition.parameters` conta parâmetros simples quando reconhecidos. Confira a assinatura, a versão e a chamada efetiva. O detector textual pode confundir funções próximas.
- Em tabelas `samples`, `run` mostra até cinco `pendingCases`. Consulte `digest E1` para ver todos. Cada `step` é uma comparação não executada com divergência na releitura local. `source` é o passo que recebeu o valor. `reference`, se presente, é uma leitura da mesma operação com comparação aprovada. Confira se serve de controle e confirme a pista isoladamente. A releitura não pontua como asserção.

- Quando há operações e fontes da missão, plan pode retornar leads com operação, arquivo, linha e uma ideia de teste. É uma busca textual limitada. Confirme a correspondência por read. A orientação é uma hipótese para tentar refutar.
- Em run com um só risco, as asserções funcionais são atribuídas a ele por padrão. Com vários, use "risks":["R1","R2"],"riskChecks":[{"risk":"R1","step":2},{"risk":"R2","step":4}]. Numere a partir de 1 após expandir samples ou relations. Ao informar riskChecks ou probes, somente passos ligados explicitamente contam. Não dê o mesmo passo a riscos diferentes. Sucesso HTTP isolado e comparação de um valor com ele mesmo não comprovam regra. O status de recusa 4xx exato pode ser uma regra.
- Após run ou replay com riscos planejados, guidance.review inclui id e próxima sugestão automática do crítico. Se escolher entre alternativas, inclua na próxima run "choice":{"review":"V1","subject":"R2","considered":["R1"],"reason":"Só o total foi verificado. Conferir persistência agora"}. Use a última revisão existente e o risco escolhido em risks. considered lista outros IDs conhecidos. A decisão fica ligada à nova execução. Não invente uma alternativa se não houver outra. Para adiar um risco, use map {"decisions":[{"subject":"R1","action":"defer","review":"V1","considered":["R2"],"reason":"Falta estoque inicial"}]}. Uma revisão automática não prova que a sugestão foi seguida.
- Para controlar uma hipótese em dois momentos, envie map {"rules":[{"statement":"O total não muda com a ordem","source":"Manual 2","status":"approved","reason":"Exigência explícita"}],"hypotheses":[{"rules":["C1"],"risks":["R1"],"statement":"A última linha substitui o acumulado","alternative":"Arredondamento","discriminator":"Inverter itens inteiros distintos"}]}. Use os IDs retornados. Após observar, map {"links":[{"hypothesis":"Q1","rule":"C1","run":"E1","role":"control","condition":"ordem original","assertions":[2]}]}. Repita com challenge, outra condição e outra preparação. Alterar só a expectativa não cria contraste.

## Execução

Ao ler `plan.runLinks`, diferencie a operação de sua verificação. Por exemplo, se o passo 1 faz uma consulta e o passo 2 confere o total retornado, use `operations` no 1 e `riskChecks` ou `probes` no 2. Em `probes`, `control` e `challenge` do mesmo efeito e risco pertencem a execuções diferentes. Use registros independentes quando a ação alterar estado.

Para um fluxo com estado, um risco de plan pode conter "flow":{"from":"aberto","event":"confirmar","to":"confirmado","effects":["saldo disponível","histórico persistido"],"strategies":["state","boundary"]}. Numere os efeitos a partir de 1. Estratégias aceitas são state, boundary, reuse, order, conservation, representation, concurrency, integration e visual. Use em run "probes":[{"risk":"R1","effect":1,"role":"control","strategy":"state","condition":"registro novo","step":3}]. No desafio, mude a preparação e descreva a nova condição. Para confirmation mantenha a mesma preparação, estratégia e condição da falha anterior, confira o mesmo efeito e os mesmos valores. Uma via alternativa é evidência de apoio. Não declare que ela repetiu literalmente o cenário.

guidance.persistence pode sugerir nova leitura após PUT, PATCH ou DELETE. Valide o consumidor e o ID corretos, inclusive quando há recusa. A ausência do aviso não comprova persistência. Para POST de mutação ou ação de interface, planeje explicitamente essa checagem.

Para misturar operações de cálculo com uma mesma rota, informe operation ou risk em todas as linhas de samples. Não repita os mesmos vínculos em operations, riskChecks ou probes. Exemplo de campos de run após cadastrar as operações e riscos e informar a hipótese, fonte, alternativa e resultado esperado.

    {"risks":["R1","R2"],"samples":{"sideEffectFree":true,"url":"/calcular","path":["body","total"],"cases":[{"operation":"Somar","risk":"R1","body":{"op":"soma","itens":[2,3]},"expected":5},{"operation":"Multiplicar","risk":"R2","body":{"op":"produto","itens":[2,3]},"expected":6}]}}

guidance.strategy.capacity estima casos de dois passos por tentativa com uma reserva final. É uma estimativa para operações independentes, não uma ordem de escrita nem uma meta de volume. Quando o resultado é booleano, a sugestão de variar o lado de uma regra considera apenas os resultados efetivamente comparados.

Para um cálculo independente sem efeitos colaterais, cubra operações distintas antes de aprofundar. Escreva as expectativas antes das chamadas. Em run pode substituir steps por "samples":{"sideEffectFree":true,"url":"/calcular","path":["body","total"],"cases":[{"body":{"x":2},"expected":4},{"body":{"x":0},"expected":0}]}. Adapte caminho e dados ao contrato real. Cada um dos N casos custa dois passos. Primeiro saem N POST, depois N asserções na mesma ordem. Não use em alterações de estado. Se houver unverifiedSteps, são pistas de comparações interrompidas. Reproduza cada divergência relevante isoladamente.

Antes de close, consulte digest sem argumentos. Ele lista divergências observadas. Escolha para run a verificação direta do sintoma, com o mínimo de operações entre a leitura e a comparação (intervening). Use as demais como apoio. Se houver hipótese alternativa sem refutação ou a expectativa não for exigida pelo produto, descreva em limitations.

Acrescente cada comando à CLI fornecida. As respostas são JSON, exceto textos de ajuda. Não há comandos de shell no plano.

Em plan, inclua "operations":["Consultar","Calcular",{"name":"Exportar","priority":"high","area":"Relatórios"}]. Em run, use "operations":[{"name":"Calcular","steps":[1,4]}] para vincular os passos da interação ou da coleta. A numeração começa em 1. Vincule cada passo a uma única operação. Para samples de uma única operação também vale "operations":["Calcular"]. Use referências a valores salvos para suas asserções. O campo portfolio de next separa operações ainda não tentadas, observadas e verificadas.

Para comparar cálculos POST sem efeitos colaterais, substitua steps por "relations":{"sideEffectFree":true,"url":"/calcular","path":["body","total"],"control":{"body":{"itens":[2,3]},"expected":5},"variants":[{"body":{"itens":[3,2]},"operator":"equals"}]}. Cada corpo gera três passos (requisição, status 200 e comparação). A primeira resposta precisa bater com o controle literal. A comparação testa variante contra controle. Aceita equals, notEquals, sameMultiset, greaterThan ou lessThan. O primeiro erro para a execução. Para outros status use steps. Cada variante usa body e exatamente um destes campos. operator compara com o controle. expected aceita um valor literal calculado de forma independente. transform usa a fórmula controle esperado × scale + offset, por exemplo {"body":{"itens":[4,6]},"transform":{"scale":2}}. Informe ao menos um fator finito. O padrão de scale é 1 e o de offset é 0. Use expected se precisar aplicar regras de arredondamento, pois transform usa Number com comparação exata.
- plan aceita flow opcional em cada risco. Informe from, event, to, effects e strategies. Em run, registre probes com risk, effect e step a partir de 1, condition, strategy e role. Use control, challenge ou confirmation. Consulte next para ver os efeitos e a próxima ação sugerida.
- map registra rules, hypotheses, links e decisions. Uma hipótese usa rules, statement, alternative e discriminator. Um vínculo usa rule, hypothesis, run, role, condition e assertions com números de passos. Uma decisão usa subject, action, reason e considered. Consulte critic para revisar lacunas. O resumo compacto indica asserções aprovadas por número e evidencia valores grandes sob demanda em evidence E1 N.
- brief reúne skill, missão e referências em uma resposta. mission mostra a missão e o limite. status mostra execuções, tempo inicial e hipóteses.
- Saída compacta substitui árvores repetidas por sameAs e omite valores muito longos. Use evidence E2 3 para consultar o terceiro passo ou evidence E2 para o registro completo.
- context "termos de busca" 5000 recupera excertos e alterações. O segundo valor limita caracteres. Mude os termos quando necessário.
- Se já conhece várias chaves, context --batch termos.json aceita um arquivo local como `{"terms":["taxaFixa","totalFinal"]}`. Procura trechos literais com as mesmas maiúsculas nas linhas dos documentos e fontes declarados. Confira a regra e as exceções com read. Se complete for falso, verifique gaps antes de decidir. Mesmo uma busca completa só informa se aquele texto aparece nessas fontes.
- Para vários lotes na mesma pasta, context --batch --stdin recebe uma linha JSON por vez, como `{"batch":"termos.json"}` ou `{"batch":{"terms":["taxaFixa"]}}`. Aguarde uma resposta por linha, confira error, complete e gaps e feche a entrada. Até 1.000 pedidos de 4.096 bytes cada. A missão e as fontes são reconferidas a cada consulta. Qualquer erro produz saída final 1.
- impact "termos" estima o impacto de mudanças locais. A saída compacta resume os dados. Consulte as fontes para validar inferências.
- plan recebe JSON. Exemplo `{"auto":false,"risks":[{"area":"serviço","title":"Limites das operações","reason":"Regra contratual","priority":"high","source":"manual"}]}`. Com auto omitido, a primeira chamada inclui até 12 critérios de aceite e 16 riscos de impacto disponíveis. Confira omitted e complemente manualmente o recorte. O retorno atribui IDs R1, R2 etc. Registre relações com `"after":["R1"]` em riscos posteriores. Prioridades aceitas são high, medium e low.
- No JSON de run, inclua `"risks":["R1"]` e a hipótese para vincular um teste. next mostra a fila, o motivo e o orçamento. Um resultado de erro técnico ou sem asserção não conta como regra conferida.
- Quando a missão listar database, em um plano use `{"action":"database","table":"items","columns":["id"],"where":{"id":1},"saveAs":"db"}` com as tabelas e colunas permitidas e de 1 a 6 filtros de igualdade. Cada filtro requer texto de até 200 caracteres ou inteiro seguro. Não use listas, null, objetos, booleanos nem where vazio. Para conferir ausência, filtre por uma chave conhecida e compare rows com []. A observação tem rows e hasMore. Limite padrão de 10 linhas, máximo de 30. Sem SQL arbitrário.
- read caminho linhaInicial mostra até 120 linhas de um arquivo listado na missão, desde a linha solicitada, por padrão 1. Leia a regra e a implementação relevante. Em planos somente de API, a árvore final fica em evidence.
- actions mostra a referência do executor.
- actions api,assert mostra apenas as seções solicitadas. digest E1 resume o experimento. Com pulse confira as tarefas dos especialistas. O cliente mediado pode limitar as funções disponíveis.
- Em missões diretas, graph, predict e diagnose consultam relações e indícios. Consulte os contratos em docs/inteligencia.md. Para explorar combinações use explore com uma campanha conforme docs/exploracao.md. Para comparar duas versões autorizadas use compare conforme docs/comparacao.md. Em missões cegas, versões de referência e adjudicação ficam reservadas ao avaliador.
- run lê um JSON UTF-8 da entrada padrão ou de arquivo. Exemplo para observar a tela
  {"steps":[{"action":"snapshot"}]}
- Cada run inicia na URL inicial. Para sustentar um relato use um plano com estes campos, todos strings exceto steps
  {"hypothesis":"...","expected":"...","source":"regra ou relação e referência","alternative":"...","steps":[{"action":"snapshot"}]}
- replay E2 repete exatamente o experimento E2. evidence E2 lê o resultado, evidence E2 plan lê os passos. O estado do navegador é novo a cada vez. O banco não é reinicializado no replay.
- close lê um único JSON UTF-8 da entrada padrão ou de arquivo
  {"summary":"...","findings":[{"title":"...","run":"E2","replay":"E3","steps":"pré-condições, massa e passos em texto","expected":"...","source":"origem do esperado","observed":"...","alternative":"alternativa considerada e como foi avaliada","impact":"...","cause":"opcional, hipótese"}],"discarded":["hipótese e motivo"],"limitations":["..."]}
  replay e cause são opcionais. Use findings vazio se faltar evidência. Um run sem hipótese ou com erro técnico não sustenta relato. Registre incertezas em limitations. O relatório final fica em .qa/report.json e .qa/report.html.
- PowerShell, envie JSON por entrada padrão com $OutputEncoding=[Text.UTF8Encoding]::new($false) e um here-string literal ou use arquivo UTF-8. Em sessão mediada não crie arquivos, use entrada padrão.

### Guia visual por achado

Em cada finding de close, preserve steps em texto e acrescente guide. Exemplo do campo opcional

    {"guide":{"setup":"Item sintético no ambiente restaurado","rule":"O saldo inclui a devolução","severity":"alta","control":"Conferir o saldo sem devolução","steps":[{"title":"Abra o item","screen":"Itens","kind":"row","target":"Item 7","fields":[["Saldo","4"]],"instruction":"Selecione o item 7.","expected":"A ficha mostra o saldo anterior."}]}}

Use 1 a 24 passos, até oito pares de textos curtos em fields e kind button, field, row, api ou read. target é obrigatório salvo para read. O número opcional at referencia uma observação alcançada no run do achado. Não invente telas. A comparação final é automática. Se a regra for incerta, indique a incerteza em source e limitations. Informe severity somente com justificativa em impact. Valores válidos são baixa, média, alta e crítica.

Somente com uma leitura autorizada já realizada, inclua dentro de guide o campo "database":{"run":"E1","step":1,"idColumn":"id"}. Omita idColumn se o identificador não for sintético e adequado para divulgação. O guia mostra no máximo três identificadores. A página não consulta o banco. A validação preenchida no HTML não grava review.
