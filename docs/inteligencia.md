# Inteligência da missão

Para procurar identificadores já conhecidos nos documentos e no código da missão, consulte a [busca literal em lote](investigation-intelligence.md).

Use o grafo para localizar evidências, a previsão para ordenar testes de regressão e o diagnóstico para decidir quais mudanças comparar ao investigar uma divergência.

~~~powershell
node src/cli.mjs --root PASTA graph consulta.json
node src/cli.mjs --root PASTA predict consulta.json
node src/cli.mjs --root PASTA diagnose sintoma.json
~~~

O arquivo é opcional. Em grafo e previsão, use por exemplo `{"query":"recibo pagamento","limit":15}`. Em diagnóstico, use `{"symptom":"O recibo omite o total pago","files":["src/recibo.mjs"],"runIds":["E2"],"limit":8}`. A versão opcional deve coincidir com a missão.

## Regras e escopo

Informe `project` e `version` na missão. Declare os arquivos em `sources` e `documents`. Os repositórios Git usam `path`, `base` e `head`. O grafo relaciona documentos, símbolos, rotas, referências a tabelas, importações locais, testes e dependências de `package.json`. A proveniência identifica os caminhos, hashes, linhas e commits disponíveis.

Inclua regras de negócio em `rules`. A origem é a missão ou um arquivo declarado e legível. A linha, a versão e a data de validade são opcionais. Os critérios de aceite entram diretamente em missões de chamado.

~~~json
{
  "rules": [
    {
      "subject": "Emissão de recibo",
      "scope": "pagamento aprovado",
      "value": "obrigatória",
      "statement": "Um pagamento aprovado emite um recibo.",
      "source": "docs/pagamentos.md",
      "line": 12
    }
  ]
}
~~~

Valores divergentes para o mesmo assunto e escopo formam uma contradição aberta. Consulte as fontes e resolva qual regra prevalece antes de usar o valor como expectativa de teste. Escreva o mesmo assunto e escopo para representar o mesmo requisito.

A biblioteca de `remember` fornece regras vigentes e achados confirmados. O coletor valida o relatório selado, o projeto, a versão de origem e o parecer mais recente. Regras só entram na versão para a qual foram registradas e até o prazo de validade. Achados confirmados de versões anteriores aparecem com a versão de origem. Revogação ou perda de evidência tira o conteúdo das consultas atuais.

Quando a missão concede `database.path` e `database.tables`, o coletor SQLite lê somente nomes de tabelas físicas e colunas permitidas, afinidade de tipos, obrigatoriedade e chave primária. A leitura se limita aos metadados projetados.

## Consultar o grafo

`graph` usa correspondência de palavras em rótulos e conteúdo indexado. O resultado inclui itens diretamente relevantes e relações próximas, dentro de `limit`. Consulte `matched`, `totals` e `gaps` para entender o recorte. As invalidações registram itens e vínculos substituídos, expirados, com confirmação indisponível ou ausentes na revisão atual.

O índice SQLite usa `QA_MEMORY_DIR` e o identificador do projeto. Sem esse diretório, fica na pasta privada da missão. Cada revisão representa a versão e o escopo declarado. Arquivos passam por verificação de hash a cada consulta. A extração é reaproveitada quando o arquivo ou intervalo Git permanece igual. `index.indexed` e `index.reused` medem essas operações. Os três comandos registram contagens no painel e salvam resultados JSON em `.qa`. Compare a revisão dos resultados ao consultá-los depois de uma mudança.

Em missões cegas, o grafo usa apenas fontes e escopo Git atuais autorizados. A memória de projeto e os arquivos JSON da análise ficam desativados.

## Prever riscos e investigar causa

`predict` atribui pontos por mudança, sinais técnicos, dependentes encontrados, regras relevantes e histórico confirmado relacionado. `reasons` mostra cada fator, seu peso e a evidência. A pontuação é ordinal e orienta a ordem dos testes. Testes relacionados por importação ou rota têm cobertura desconhecida até a conferência de suas asserções.

`diagnose` combina o sintoma, arquivos autorizados, resultados de asserções verificadas na sessão e commits locais que tocam os arquivos. Em missões com um único repositório, informe `knownGood` e `knownBad` para restringir a busca a um intervalo ancestral dentro das referências declaradas. O comando imprime as pistas, a confiança e a próxima checagem. Confirme a causa comparando a mesma asserção e a mesma massa entre versões.

A análise estática trabalha com até 80 fontes explícitas, quatro repositórios e 20 mudanças por repositório. A busca de commits usa até 40 por caminho selecionado. A identificação de rotas, tabelas e importações cobre padrões estáticos. `gaps` registra fontes omitidas, limites de busca e evidência ausente.

## Conferir a origem de uma regra

A consulta à biblioteca e o mapa verificam se o relatório, os arquivos das execuções citadas e o último parecer ainda correspondem ao que foi guardado. Se uma regra sumir, confira a versão, a validade e os originais. A função interna `auditLibrary`, disponível por código, examina por padrão até 200 entradas em ordem de identificador e distingue prova ausente, alterada, revogada ou substituída. Registros antigos sem resumo do parecer ficam como `unproven`. Confira a evidência antes de guardar a regra novamente. Em relatórios antigos sem execução citada, a verificação cobre o relatório e o parecer. Isso não comprova reprodução. Esse controle não verifica a identidade de quem revisou. A contagem de defeitos distintos usada no custo também suspende confirmações com arquivos citados ausentes ou alterados. Um identificador de problema e um identificador local de achado pertencem a conjuntos diferentes, mesmo quando têm o mesmo texto.
