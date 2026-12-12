# Comandos de sessão

Acrescente cada comando à CLI fornecida. As respostas são JSON, exceto textos de ajuda. Não há comandos de shell no plano.
- brief reúne skill, missão e referências em uma resposta. mission mostra a missão e o limite. status mostra execuções, tempo inicial e hipóteses.
- Saída compacta substitui árvores repetidas por sameAs e omite valores muito longos. Use evidence E2 3 para consultar o terceiro passo ou evidence E2 para o registro completo.
- context "termos de busca" 5000 recupera excertos e alterações. O segundo valor limita caracteres. Mude os termos quando necessário.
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
