# Agenda de pesquisa em investigação funcional

Este registro preserva a visão, os critérios, as fases e as hipóteses da pesquisa antes da reorganização. O foco e a pausa dos painéis abaixo valem apenas para esses estudos. Para a direção da plataforma, consulte a [visão atual](../../VISION.md) e o [roadmap](../../ROADMAP.md).

## Objetivo da pesquisa

Ajudar profissionais de QA a encontrar e reproduzir defeitos relevantes que passariam despercebidos com o mesmo modelo, tempo e fontes disponíveis. Quando a descoberta empatar, buscamos reduzir o trabalho necessário sem perder qualidade.

### O que muda para quem testa

O [Investigation Intelligence](../investigation-intelligence.md) acompanha a investigação desde a escolha de um caminho até a reprodução e a próxima entrega do produto. O valor acumulado aparece quando a equipe precisa repetir menos trabalho e continua encontrando os problemas importantes.

Ao investigar um cancelamento, o QA precisa saber qual consequência verificar, por que ela importa e como comprová-la. Uma confirmação na tela pode coexistir com uma cobrança posterior incorreta. O resultado útil identifica a regra aplicável, registra o estado observado depois da operação e permite que outra pessoa reproduza o efeito. Se faltar evidência, o relatório explicita a dúvida.

| Capacidade desejada | Evidência de valor |
| --- | --- |
| Conhecer o produto | Uma regra autorizada muda uma decisão e ajuda a comprovar um defeito. |
| Escolher o teste | Com o mesmo orçamento, a investigação cobre um caminho relevante antes omitido. |
| Verificar o efeito | Uma segunda execução independente reproduz o resultado e descarta uma explicação alternativa. |
| Aprender entre missões | Uma lição ajuda em famílias inéditas sem transportar dados privados entre produtos. |

### Como saber se avançamos

Acompanhar alvos distintos comprovados, perdas críticas, precisão e reprodução. Medir tokens, tempo de investigação e, quando instrumentado, tempo humano. Registrar ausências de medição. A seleção de uma skill serve para diagnóstico.

O foco deste estudo é investigação funcional em laboratório sintético. A [estratégia](#estratégia-de-investigação-funcional) orienta decisões, o [roadmap](#fases-da-pesquisa) define a sequência e o [backlog](#hipóteses-de-pesquisa) preserva alternativas. As [permissões do projeto](../../AGENTS.md) prevalecem em todas as etapas.

## Estratégia de investigação funcional

[Objetivo](#objetivo-da-pesquisa) · [Objetivo permanente da investigação](../investigation-intelligence.md#objetivo-permanente) · [Prioridades](#fases-da-pesquisa) · [Hipóteses](#hipóteses-de-pesquisa)

### Uma pergunta por rodada

1. Descrever a tarefa do QA, a limitação observada e a evidência. Verificar se o modelo ou uma ferramenta existente já resolve a tarefa.
2. Escolher a menor comparação capaz de refutar a hipótese. Fixar referência, mudança, casos, orçamento, métricas, danos inaceitáveis e condição de parada antes da execução.
3. Executar em pares equivalentes. Preservar tentativas negativas. Separar falha técnica, entrega de instruções, decisão e efeito funcional.
4. O avaliador julga sem conhecer os grupos. O responsável pela campanha consolida a evidência e recomenda confirmar, manter a referência ou encerrar. O proprietário prioriza a próxima hipótese.
5. Registrar resultado e limitações nos [experimentos](../governanca/experimentos.md). Atualizar o [roadmap](#fases-da-pesquisa) e a [hipótese correspondente](#hipóteses-de-pesquisa) com a decisão e um link para a prova.

### Ordem das decisões

No [Investigation Intelligence](../investigation-intelligence.md), separe localização de fontes, escolha de caminhos, diagnóstico e reprodução. Compare o uso da ferramenta ao mesmo modelo com pedido profissional, inclusive com notas e scripts simples quando viáveis. Meça a atuação de profissionais humanos em uma trilha própria. Mantenha separados o custo da primeira missão e o acumulado de uma sequência.

| Pergunta | Regra |
| --- | --- |
| A comparação é válida? | Isolamento, permissões, equivalência e coleta íntegra vêm primeiro. Uma campanha inválida não demonstra empate. |
| Houve dano? | Conferir perdas críticas, alertas refutados, precisão, inconclusivos e reprodução antes de aceitar ganho. |
| A descoberta melhorou? | Mostrar ganhos e perdas por família. O total pode ocultar a troca de um crítico por um defeito menor. |
| Quanto custou? | Incluir controles e tentativas falhas. Comparar tempo e tokens por resultado. Registrar carga humana separadamente. |
| O ganho se repete? | Confirmar em famílias inéditas antes de recomendar adoção. Para generalizar, aplicar os [critérios de excelência](../criterios-excelencia.md). |

### Limites de investimento

Manter uma hipótese funcional ativa por vez. Corrigir o mínimo para medir com segurança. Uma hipótese sem sinal fica arquivada até surgir evidência nova. Não selecionar apenas exemplos em que a referência perdeu. Preservar casos de desenvolvimento separados da reserva cega. Não transformar gabaritos em conhecimento de produto.

A comparação do pacote completo mede seu efeito conjunto. Atribuir ganho a um componente requer outra comparação variando apenas esse componente. A [fase 3.4](../engenharia/fase-3-4.md) testa o pacote atual. A entrega antecipada de regras permanece fora dela.

## Fases da pesquisa

[Objetivo](#objetivo-da-pesquisa) · [Estratégia](#estratégia-de-investigação-funcional) · [Backlog](#hipóteses-de-pesquisa)

**Próxima decisão** — definir como validar o encerramento do supervisor antes de outra comparação. O [preparo da 3.4](../../evals/results/pacote-f34.md) foi interrompido. A pergunta sobre benefício funcional continua aberta. A [fase 3.3](../../evals/results/recepcao-f33.md) comprovou recebimento em quatro sessões por produto. Só uma das duas execuções fechou. Os seis pares ficaram pendentes.

### Agora

O [piloto de consultas e investigação](../../evals/results/fluxo-investigacao.md) separa tempo de resposta, descoberta livre e custo de reavaliar regras. A consulta sequencial é opcional. O piloto não substitui o preparo da fase 3.4 nem autoriza promover os interpretadores experimentais.

Na frente de [Investigation Intelligence](../investigation-intelligence.md), a [consulta de continuidade](../../evals/results/continuidade.md) e a [localização de chaves](../../evals/results/contexto-lote.md) são recursos sob demanda. A [comparação de dez entregas](../../evals/results/valor-acumulado.md) inclui a recuperação e reconferência em processos independentes. Ainda falta medir o trabalho ativo de manter notas e scripts e recuperar decisões antigas em tarefas equivalentes. Mantenha a seleção de caminhos independente. A restrição de supervisão abaixo continua valendo para o pacote completo.

| Etapa | Entrega | Decisão |
| --- | --- | --- |
| 3.4 · Encerrada no preparo | [Plano e orçamento](../engenharia/fase-3-4.md), [checklist](../engenharia/fase-3-4-checklist.md) e [prompt](../engenharia/fase-3-4-prompt.md) | [Resultado inconclusivo](../../evals/results/pacote-f34.md). Nenhum par iniciado. |
| 3.5 · Diagnóstico | Examinar a falha de supervisão. Não há pares da 3.4 para classificar por família. | Se houver sinal favorável, priorizar confirmação independente. Se ambos atingirem o teto, propor casos mais discriminantes. Nos demais resultados válidos, escolher no máximo uma hipótese sustentada. |

### Caminhos condicionais

Escolher pelo impacto das perdas observadas, pela recorrência em famílias distintas e pelo custo de testar a hipótese. A numeração serve para localizar iniciativas. É possível ir da 3.5 diretamente à 6, por exemplo.

| Fase | Quando priorizar | Resultado esperado |
| --- | --- | --- |
| 4 · Conhecimento contextual | Regra ou precedente relevante ausente ou tardio, H02 ou H06 | Evidência de que antecipar contexto melhora a descoberta. |
| 5 · Exploração | Caminho omitido apesar da regra compreendida, H03 | Mais alvos com o mesmo orçamento de ações. |
| 6 · Estados | Ação correta e efeito ignorado, H04 | Identificar e reproduzir uma consequência antes perdida. |
| 7 · Impacto | Dependência indireta desconhecida, H05 | Demonstrar ganho com um mapa mínimo de consumidores. |
| 8 · Transferência | Intervenção promissora em triagem | Confirmar em casos inéditos e depois medir generalização conforme os [critérios](../criterios-excelencia.md). |
| 9 · Expansão | Ganho replicado e necessidade própria da área | Avaliar separadamente automação, desempenho, segurança defensiva ou métricas, com escopo próprio. |

### Entregas e governança

| Estado | Objetivo | Como conferir |
|---|---|---|
| Disponível | Guias de reprodução por achado | [Contrato e exemplo](../guia-reproducao.md) |
| Em validação na develop | Processo de desenvolvimento e CI | [Procedimento de integração](../governanca/desenvolvimento.md) |
| Próxima publicação | Preparar uma candidata e apresentar o conjunto ao proprietário | [Critérios de entrega](../governanca/versionamento.md) |
| Para avaliar | Proteção nativa das branches se o plano permitir | [Decisão 0001](../arquitetura/decisoes/0001-integracao.md) |

As propostas futuras dependem da priorização do proprietário. A investigação 43.1 permanece referência histórica. Uma nova campanha de otimização depende de nova hipótese e orçamento.

## Hipóteses de pesquisa

[Roadmap](#fases-da-pesquisa) · [Critérios de decisão](#estratégia-de-investigação-funcional) · [Banco de ideias](../planos-futuros/README.md)

A coordenação registra evidências e o proprietário escolhe a próxima prioridade. Os números identificam hipóteses, sem compromisso de implementar todas.

| ID e estado | Evidência ou lacuna | Menor teste e condição de saída |
| --- | --- | --- |
| H01 · Inconclusiva | A [3.3](../../evals/results/recepcao-f33.md) fechou 1/2 execuções e deixou seis pares pendentes. | A [3.4](../../evals/results/pacote-f34.md) parou no preparo. Exigir validação do supervisor e novo protocolo aprovado antes de outra rodada. |
| H02 · Condicional | Na [3.0](../../evals/results/investigacao-f3.md), oferecer a fonte elevou decisões de 8/12 para 12/12 com 2,3% mais tokens totais. A [busca](../../evals/results/busca-retomada.md) ficou abaixo da meta. | Se a regra chegar tarde em famílias distintas, manter o mesmo acervo e variar apenas o destaque inicial escolhido sem gabarito. Suspender busca adicional se a descoberta não melhorar. |
| H03 · Suspensa | Nas [rodadas 40 e 42](../../evals/results/valor-acumulado.md) antecipar sugestões perdeu causas e complementar o plano perdeu uma oportunidade crítica frente a outro script. | Reabrir com nova família de omissões documentadas. Preservar o limite de ações, comparar com o melhor complemento simples e exigir ganho em alvos comprovados. |
| H08 · Em espera | Na [comparação de histórico](../../evals/results/valor-acumulado.md) a economia frente à releitura também ocorreu com notas. | Investigar o custo humano de recuperar a justificativa após troca de versão e de responsável. Comparar com notas versionadas, incluir manutenção do script e medir tempo ativo em tarefas inéditas. |
| H04 · Condicional | Falta medir efeitos ignorados após ações corretas. | Se o efeito passou despercebido, comparar leitura usual e comparação de estados autorizados. Rejeitar se apenas aumentar alertas sem prova. |
| H05 · Condicional | Falta demonstrar perdas por dependência desconhecida. | Se recorrentes, oferecer um mapa mínimo de consumidores indiretos antes de construir um grafo. Medir defeitos adicionais sem novos falsos positivos. |
| H07 · Uso opcional | A [consulta literal](../../evals/results/contexto-lote.md) cobriu as referências em lote. Um filtro simples também conseguiu. | Reabrir otimização quando houver custo recorrente de preparar ou revisar filtros. Medir preparação, chamadas, tempo, tokens e achados por entrega contra script reutilizado. Descartar ativação automática sem ganho frente ao controle completo. |
| H06 · Em espera | Não há evidência suficiente de benefício de precedentes históricos. | Se precedentes ausentes explicarem perdas, comparar exemplos sintéticos revisados e contexto comum em famílias diferentes. Descartar ganhos que dependam de revelar o alvo. |

### Em pausa

Ativação espontânea, novas camadas de coordenação, painéis e expansão para outras áreas aguardam uma limitação demonstrada. Continuam manutenção e correções necessárias. A seleção automática ficou em 0/16 no [ensaio fatorial](../../evals/results/recepcao-f33.md). Esse resultado sozinho não justifica outra rodada.

Para incluir uma ideia, registrar tarefa, evidência, hipótese, alternativa existente, contraste mínimo, custos, risco, critério de abandono e responsável. Para reabrir, anexar o resultado anterior e explicar o que mudou.
