# Conferir os eventos de uma missão

Use o [observatório existente](medicao-operacional.md) para comparar versões na mesma série. No ambiente de engenharia, [auditEvents](../../scripts/observatory/missions/events.ts) confere uma tentativa e seu lote opcional em memória. A [decisão](../arquitetura/decisoes/0046-eventos.md) mantém o perfil de uso independente.

## Coletar

1. Valide a tentativa no histórico. O responsável pela coleta fixa a identidade com `eventBinding(record, environment)` antes de receber as respostas. A assinatura de conteúdo serve para conferir a associação. Não autentica o produtor. Preserve o protocolo, o braço, o modo em configuration, o cliente, o esforço, a revisão e o agente. Use um identificador opaco de ambiente conferido com o manifesto local.
2. Gere o envelope `qa-mission-events/1` com binding, mission, attempt, agent, environment, usageMode e events. Os [testes](../../tests/unit/mission-events.test.ts) mostram as entradas e resultados completos. Use um lote por tentativa com uma origem de contador. Em modo cumulative comece em zero. Se entrar no meio da sessão, converta diferenças fora da biblioteca com uma leitura anterior confirmada ou marque como ausentes.
3. Use seq desde zero, turn desde um, id único, parent anterior ou nulo e at em UTC. Informe clock como observed na observação ou imported na importação. Em replay, a ordem vem dos registros. Não atribua a hora da importação ao operador. Cada raiz de modelo contém o incremento do turno ou o acumulado. Informe reset somente ao reiniciar o contador cumulativo. Separe input novo, output, cacheRead e cacheWrite. Use null para ausência. Uma raiz sem medição compromete o total. Os custos de filhos nunca entram novamente.
4. Use call para identificar a consulta, tool para a operação e reason para indicar repetição. Informe source como model, tool, client ou human e origin como manual, history, query, result, summary, detail, answer ou unknown. Guarde apenas referências opacas e revisão. bytes mede o tamanho observado. durationMs mede o tempo observado. Não distribua totais entre chamadas sem contador. Marque perda de transporte com lost. Um erro ou timeout observado na ferramenta continua disponível para análise.
5. Remova textos, caminhos, nomes privados e segredos antes de enviar ao painel. Guarde os originais somente na área privada autorizada até a conferência. Mantenha referências sanitizadas para reproduzir o estudo. O operador deve verificar a existência e a identidade das provas.

## Interpretar e reverter

Sem eventos, o resultado é absent. Em blocked, investigue o primeiro erro antes de comparar. Em ready, confira cada comparison. Suspenda a comparação econômica em mismatch, partial ou not-compared até reconciliar com o produtor. Validade estrutural não comprova uma ação. Use [firstDeviation](avaliadores.md) com a leitura independente e preserve o primeiro elo desconhecido. Não conclua que ler um arquivo novamente foi desperdício sem verificar mudanças, invalidações e custo real.

Na raiz de engenharia, execute `node --import tsx --test tests/unit/mission-events.test.ts`. Para desligar, omita o anexo e preserve o histórico. Nenhum serviço ou pacote novo é necessário.
