# Ciclo de desenvolvimento e medição

Em uma alteração pequena, execute o teste afetado e, se o escopo combinar, a amostra rápida. Antes de integrar use a completa. Uma alteração nos contratos, arquivos compartilhados, persistência, configuração ou CI também exige validação integral. A [política de qualidade](../governanca/qualidade.md) continua em vigor.

## 1. O que já aprendemos?

No checkout de desenvolvimento com Node 24 e npm ci, procure até três [observações](../../evals/aprendizados/README.md) pertinentes e leia o relatório original. Exemplo para uma alteração na elaboração de planos.

```sh
npm run engineering -- lessons qa-planejar plano
```

A APR-0002 lembra que nove aprovações podiam esconder um décimo critério. O agente deve confrontar a hipótese com o novo problema. Na entrega, registre uma descoberta reutilizável com sua comparação, inclusive um resultado negativo. Se não surgir uma descoberta, basta indicar isso no PR. Nunca alimente uma missão cega com esse índice. A utilidade para outras skills continua sem medição.

### Separar consulta local e resumo

Use `npm run engineering -- lessons-summary` para obter apenas `schema`, `status` e `observations`. Somente notas internas em estado de observação entram na contagem. Uma nota suspensa válida fica de fora. Uma nota privada ou inválida impede a leitura do catálogo inteiro. Se faltar uma skill na consulta local, a lista de sugestões fica vazia. O comando não inclui nomes, textos, caminhos, termos pesquisados ou identificadores. A quantidade ainda pode permitir inferências sobre o volume de trabalho.

O arquivo `artifacts/engineering/lessons.json` recebe esse mesmo formato, inclusive ao consultar sugestões com `lessons`. A saída local de `lessons` continua mostrando identificadores ou sugestões completas. Mantenha-a fora de logs compartilhados. O arquivo deixou de conter uma lista. Adapte leitores antigos para interpretar o objeto de resumo ou consulte as sugestões localmente.

Use somente o resumo de uma execução bem-sucedida e com `status` igual a `checked`. Se a validação falhar, a ferramenta tenta gravar `unavailable` com contagem nula. Uma falha de escrita pode deixar o arquivo anterior. Para diagnosticar a recusa, confira localmente a visibilidade, os campos, os trechos das fontes e a permissão de gravação. Preserve diretórios antigos em área privada e não reutilize seus índices para exportação.

## 2. Como receber retorno local?

```sh
npm run engineering -- quick 2
npm run engineering -- pilot 2 10
npm run engineering -- shadow
npm run test:parallel
npm run check
```

- `quick 2` roda apenas os 16 arquivos explícitos em [test-plan.ts](../../scripts/engineering/test-plan.ts). É um atalho local de funções e contratos sem escrita compartilhada. Para testes que leem a distribuição, compile antes. A lista inclui leitura do catálogo. Não altere o catálogo, os testes ou o build durante uma rodada.
- `pilot 2 10` compara série com dois processos. Descarta o primeiro par dos tempos e o inclui nas verificações de estabilidade. Os dez pares seguintes alternam a ordem. `clean: false` invalida o uso para qualificação. `passed` indica equivalência e aprovação das execuções, inclusive as desativadas como erro. Avalie o ganho e as demais metas à parte.
- O inventário de referência tem 208 IDs. A assinatura em [cases.ts](../../scripts/engineering/cases.ts) usa SHA-256 do JSON do vetor ordenado das chaves, com caminho relativo, sequência de títulos e ocorrência. Na mudança intencional revise os IDs anteriores e posteriores com o plano, atualize o piloto e a assinatura no mesmo PR. Nunca ajuste o valor só para ficar verde.
- `npm run antes-de-enviar` confere o lockfile, compila, roda os verificadores de texto e de código e os testes que alcançam a mudança pelos imports (até 40 arquivos, um por vez). É uma conferência leve: a CI escolhe com a gravação, que também vê leituras, pastas e processos.
- As partes são equilibradas pelos tempos de [quality/test-times.json](../../quality/test-times.json). Para atualizar, baixe os manifestos de uma execução completa com `gh run download ID --pattern '*-part-*' --dir PASTA` (Linux e Windows) e rode `npm run ci:tempos -- PASTA`. Atualize quando a divisão ficar desigual.
- Na CI, um PR roda os testes que a [gravação da develop](../arquitetura/decisoes/2026-12-25-ci-testes-da-mudanca.md) liga à mudança. O trabalho Plano informa o modo e a quantidade. Uma execução completa publica em cada parte um arquivo `uso-*.tsv`. Para simular a escolha sem rodar testes, baixe os manifestos com `gh run download` e junte com `node scripts/ci/mapa.ts PASTA ARQUIVO`.
- `shadow` compara o commit em QA_BASE_SHA ao HEAD. A CI registra a sugestão no trabalho Estática Linux. Os arquivos em série permanecem incluídos. Para mudanças elegíveis rastreia imports estáticos diretos e transitivos. Alteração compartilhada, exclusão, renomeação, base desconhecida ou grafo incompleto exigem a completa. A análise não identifica toda leitura dinâmica. Um erro no passo opcional invalida a amostra. Nenhuma seleção autoriza pular a CI.
- `npm run test:parallel` recompila uma vez e executa a suíte inteira com até dois processos de teste. `npm test` continua disponível em série por padrão. Nunca rode dois comandos contra a mesma distribuição simultaneamente.
- Na CI, os testes rodam em 6 a 8 partes, conforme os tempos medidos. Cada parte usa 4 processos nos dois sistemas. A [avaliação de 17 de dezembro](../../evals/results/engenharia-suite-20261217.md) recomendava menos processos e foi substituída por [Testes simultâneos por padrão](../arquitetura/decisoes/2026-12-25-testes-simultaneos.md).
- `all 2 10` compara os dois modos na suíte inteira e exige orçamento de laboratório. O piloto de 16 arquivos e a seleção de impacto permanecem separados. O campo `scheduling` descreve a distribuição dos arquivos, independentemente do campo `groups` da seleção.
- Cada arquivo roda em um processo isolado. Um arquivo novo divide a máquina com os outros. A [lista de exceções](../../quality/serial-files.json) guarda os que rodam sozinhos, um por vez, e o motivo de cada um. Todos os arquivos encontrados entram na rodada. Todo teste precisa de diretório temporário exclusivo, porta dinâmica, encerramento dos servidores, limpeza da massa e leitura sem recompilar o build compartilhado. Se um teste falhar só quando divide a máquina, corrija o teste. Use a lista apenas quando ele mede tempo ou precisa de um recurso único.
- Se a execução falhar, preserve o JSON e o primeiro erro. Investigue com o mesmo SHA e a mesma massa. Uma repetição verde não apaga o resultado original. No Windows confirme que `bash --version` funciona. Se o atalho do WSL falhar por falta de Bash, priorize o diretório bin do Git apenas no processo de validação.

A distribuição usa um diretório temporário novo por execução e restaura o ambiente antes de sair, inclusive em falhas. Uma interrupção forçada do lançador pode impedir essa limpeza. Conserve o diagnóstico da tentativa e verifique a propriedade dos arquivos antes de qualquer remoção. A CI continua exigindo resultados separados de testes, análise estática e contrato das skills. Use o [ADR 0007](../arquitetura/decisoes/0007-paralelismo.md) para revisar mudanças.

## 3. Como auditar?

Os JSONs ficam em `artifacts/engineering/`. Preserve os resultados por tentativa fora do Git. Um processo abortado pode não gravar o relatório. Nesse caso registre a tentativa interrompida como inválida e confira a limpeza. Não faça nova tentativa para esconder falhas. Para consultar uma execução concluída use GitHub CLI autenticada com acesso de leitura.

```sh
npm run engineering -- ci 49964799389 1
```

O relatório contém instantes em milissegundos Unix, fila por job, etapas e segundos somados dos executores. A primeira resposta mede do início da tentativa até o primeiro controle relevante concluído ou erro. O custo financeiro, a espera anterior à criação da execução e os campos ausentes ficam sem medição. Use `impact.json` do mesmo job para confirmar base, SHA executado, imagem e tentativa. O SHA do evento pode diferir do merge testado. Separe falhas, cancelamentos, plataforma, caches e tentativas.

Para comparar cobertura, compile uma vez no SHA congelado. Envolva cada braço isoladamente com c8. Use os mesmos filtros de `npm run coverage` e diretórios novos por braço e par. Exemplo de coleta de diagnóstico em um par.

```sh
npm run build
npx c8 --all --src src --src scripts --reports-dir=artifacts/engineering/serial --reporter=json npm run engineering -- arm 1
npx c8 --all --src src --src scripts --reports-dir=artifacts/engineering/parallel --reporter=json npm run engineering -- arm 2
```

Cada comando reúne a cobertura dos processos daquele braço. O exemplo inclui todos os scripts. Para decisão aplique o perfil exato da CI a cada conjunto, confira os casos pelo manifesto e os limites do [experimento](../../evals/experiments/EXP-0005.md). Não some os dois braços. Use os tempos sem instrumentação para medir velocidade.

## 4. Quando adotar?

Revise os primeiros dez PRs e mensalmente. Reúna vinte PRs elegíveis com a sugestão salva e os resultados integrais no mesmo SHA. Compare cada falha relevante com a seleção antes de classificar uma perda. Relate falhas avaliáveis, perdas e quantas vezes a seleção recorreu à completa. Ausência de falhas deixa a detecção sem medição. A meta de desenvolvimento é retorno local até 30 segundos, rascunho até dois minutos, develop até oito e main até quinze nas medianas. Trate p95 como descritivo até 30 observações comparáveis por condição. A ativação de uma política mais rápida exige novo PR e os controles do EXP-0005. Em qualquer perda crítica, suspenda o uso e preserve a evidência.

Consulte a [triagem após o fechamento](triagem-local.md) para avaliar uma proposta com dados sintéticos.
