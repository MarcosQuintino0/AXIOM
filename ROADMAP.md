# Roadmap do QA Intelligence

[Visão](VISION.md) · [Estratégia](STRATEGY.md) · [Backlog](BACKLOG.md)

**Próxima decisão** — definir como validar o encerramento do supervisor antes de outra comparação. O [preparo da 3.4](evals/results/pacote-f34.md) foi interrompido. A pergunta sobre benefício funcional continua aberta. A [fase 3.3](evals/results/recepcao-f33.md) comprovou recebimento em quatro sessões por produto. Só uma das duas execuções fechou. Os seis pares ficaram pendentes.

## Agora

O [piloto de consultas e investigação](evals/results/fluxo-investigacao.md) separa tempo de resposta, descoberta livre e custo de reavaliar regras. A consulta sequencial é opcional. O piloto não substitui o preparo da fase 3.4 nem autoriza promover os interpretadores experimentais.

Na frente de [Investigation Intelligence](docs/investigation-intelligence.md), a [consulta de continuidade](evals/results/continuidade.md) e a [localização de chaves](evals/results/contexto-lote.md) são recursos sob demanda. A [comparação de dez entregas](evals/results/valor-acumulado.md) inclui a recuperação e reconferência em processos independentes. Ainda falta medir o trabalho ativo de manter notas e scripts e recuperar decisões antigas em tarefas equivalentes. Mantenha a seleção de caminhos independente. A restrição de supervisão abaixo continua valendo para o pacote completo.

| Etapa | Entrega | Decisão |
| --- | --- | --- |
| 3.4 · Encerrada no preparo | [Plano e orçamento](docs/engenharia/fase-3-4.md), [checklist](docs/engenharia/fase-3-4-checklist.md) e [prompt](docs/engenharia/fase-3-4-prompt.md) | [Resultado inconclusivo](evals/results/pacote-f34.md). Nenhum par iniciado. |
| 3.5 · Diagnóstico | Examinar a falha de supervisão. Não há pares da 3.4 para classificar por família. | Se houver sinal favorável, priorizar confirmação independente. Se ambos atingirem o teto, propor casos mais discriminantes. Nos demais resultados válidos, escolher no máximo uma hipótese sustentada. |

## Caminhos condicionais

Escolher pelo impacto das perdas observadas, pela recorrência em famílias distintas e pelo custo de testar a hipótese. A numeração serve para localizar iniciativas. É possível ir da 3.5 diretamente à 6, por exemplo.

| Fase | Quando priorizar | Resultado esperado |
| --- | --- | --- |
| 4 · Conhecimento contextual | Regra ou precedente relevante ausente ou tardio, H02 ou H06 | Evidência de que antecipar contexto melhora a descoberta. |
| 5 · Exploração | Caminho omitido apesar da regra compreendida, H03 | Mais alvos com o mesmo orçamento de ações. |
| 6 · Estados | Ação correta e efeito ignorado, H04 | Identificar e reproduzir uma consequência antes perdida. |
| 7 · Impacto | Dependência indireta desconhecida, H05 | Demonstrar ganho com um mapa mínimo de consumidores. |
| 8 · Transferência | Intervenção promissora em triagem | Confirmar em casos inéditos e depois medir generalização conforme os [critérios](docs/criterios-excelencia.md). |
| 9 · Expansão | Ganho replicado e necessidade própria da área | Avaliar separadamente automação, desempenho, segurança defensiva ou métricas, com escopo próprio. |

## Entregas e governança

| Estado | Objetivo | Como conferir |
|---|---|---|
| Disponível | Guias de reprodução por achado | [Contrato e exemplo](docs/guia-reproducao.md) |
| Em validação na develop | Processo de desenvolvimento e CI | [Procedimento de integração](docs/governanca/desenvolvimento.md) |
| Próxima publicação | Preparar uma candidata e apresentar o conjunto ao proprietário | [Critérios de entrega](docs/governanca/versionamento.md) |
| Para avaliar | Proteção nativa das branches se o plano permitir | [Decisão 0001](docs/arquitetura/decisoes/0001-integracao.md) |

As propostas futuras dependem da priorização do proprietário. A investigação 43.1 permanece referência histórica. Uma nova campanha de otimização depende de nova hipótese e orçamento.
