# Comandos de sessão

Acrescente cada comando à CLI fornecida. As respostas são JSON, exceto textos de ajuda. Não há comandos de shell no plano.
- brief reúne skill, missão e referências em uma resposta. mission mostra a missão e o limite. status mostra execuções, tempo inicial e hipóteses.
- Saída compacta substitui árvores repetidas por sameAs e omite valores muito longos. Use evidence E2 3 para consultar o terceiro passo ou evidence E2 para o registro completo.
- context "termos de busca" 5000 recupera excertos e alterações. O segundo valor limita caracteres. Mude os termos quando necessário.
- read caminho linhaInicial mostra até 120 linhas de um arquivo listado na missão, desde a linha solicitada, por padrão 1. Leia a regra e a implementação relevante. Em planos somente de API, a árvore final fica em evidence.
- actions mostra a referência do executor.
- run lê um JSON UTF-8 da entrada padrão ou de arquivo. Exemplo para observar a tela
  {"steps":[{"action":"snapshot"}]}
- Cada run inicia na URL inicial. Para sustentar um relato use um plano com estes campos, todos strings exceto steps
  {"hypothesis":"...","expected":"...","source":"regra ou relação e referência","alternative":"...","steps":[{"action":"snapshot"}]}
- replay E2 repete exatamente o experimento E2. evidence E2 lê o resultado, evidence E2 plan lê os passos. O estado do navegador é novo a cada vez. O banco não é reinicializado no replay.
- close lê um único JSON UTF-8 da entrada padrão ou de arquivo
  {"summary":"...","findings":[{"title":"...","run":"E2","replay":"E3","steps":"pré-condições, massa e passos em texto","expected":"...","source":"origem do esperado","observed":"...","alternative":"alternativa considerada e como foi avaliada","impact":"...","cause":"opcional, hipótese"}],"discarded":["hipótese e motivo"],"limitations":["..."]}
  replay e cause são opcionais. Use findings vazio se faltar evidência. Um run sem hipótese ou com erro técnico não sustenta relato. Registre incertezas em limitations. O relatório final fica em .qa/report.json e .qa/report.html.
- PowerShell, envie JSON por entrada padrão com $OutputEncoding=[Text.UTF8Encoding]::new($false) e um here-string literal ou use arquivo UTF-8. Em sessão mediada não crie arquivos, use entrada padrão.
