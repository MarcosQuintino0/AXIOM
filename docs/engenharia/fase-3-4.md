# Fase 3.4 · O pacote ajuda a encontrar defeitos?

**Estado** — planejamento. Esta página não registra execuções. [Checklist](fase-3-4-checklist.md) · [Prompt](fase-3-4-prompt.md) · [Roadmap](../../ROADMAP.md)

A [3.2](../../evals/results/entrada-funcional.md) atingiu 2/2 alvos nos dois grupos. Na [3.3](../../evals/results/recepcao-f33.md), a ponte recusou campos de 241 e 502 unidades antes da CLI. Retomamos a pergunta pendente do [EXP-0017](../../evals/experiments/EXP-0017.md) em uma campanha nova. Não reutilizar os resultados como pares novos.

## 1. Decisão e limites

Hipótese H01 — em seis pares livres, o pacote completo comprova mais alvos dentro do limite de custo ou preserva os alvos e economiza tokens. Trata-se de triagem. A única intervenção de engenharia permitida pelo plano é reparar a entrega do relatório no laboratório. Congelar o pacote operacional. Não alterar roteamento, memória, prompts internos, ferramentas de investigação ou apresentação das regras. Ativação espontânea é diagnóstico.

Usar somente dois sistemas sintéticos locais autorizados, restauráveis, em área de QA separada. Frontend e backend em leitura. Operações funcionais apenas pela interface autorizada. Sem produção, clientes, testes de segurança, dados privados, reservas antigas ou avaliação cega oficial. Os casos desta fase são de desenvolvimento. Seguir [permissões](../../AGENTS.md), [laboratório](../laboratorio.md) e [protocolo experimental](../governanca/experimentos.md).

## 2. Responsabilidades e congelamento

- Coordenação registra o próximo ID livre em [experimentos](../../evals/experiments/README.md) e vincula a [referência](../../evals/baselines/README.md) antes de editar. Registrar SHA do kit, cliente, perfis, permissões, hashes de fontes, modelo, esforço pedido e efetivo se verificável, limites, ordem, métricas e critérios. Fixar a revisão da ponte após o reparo e antes das sessões.
- Custodiante guarda fora do Git as famílias, criticidade, efeitos esperados, estados iniciais, controles, critérios exatos e chave dos grupos. Curador sem gabarito equaliza fontes e pedidos. Não escolher casos por falhas prévias de M.
- Operador recebe uma missão por sessão limpa sem acesso ao plano, histórico, juiz, gabarito ou resultados anteriores. Preferir o cliente e modelo da [referência anterior](../../evals/baselines/recepcao-f33.md). Se indisponíveis, declarar nova referência antes de começar. Nunca misturar modelos na rodada.
- Avaliador independente recebe relatos e evidências anonimizados em formato comum após travar as tentativas. Julgar antes de revelar M/P. Revisor independente reproduz achados em instâncias restauradas. Isolar o checkout de engenharia e os planos dos operadores, juiz e revisor. Embaralhar os relatos com IDs aleatórios e retirar número do par, sequência, horários absolutos, selos e marcas do kit. Preservar a ordem relativa das ações como evidência. Conservar originais restritos. Registrar suspeitas de quebra de cegamento.

## 3. Orçamento proposto e parada

Uma rodada, até 24 horas ativas no total, incluindo análise e fechamento. Registrar pausas e tempo de parede. Usar cotas disponíveis, sem compras. Os tetos por sessão incluem cache e auxiliares. Estimativas do cliente não equivalem a cobrança.

| Operação | Sessões | Tokens por sessão | USD por sessão | Segundos por sessão |
| --- | ---: | ---: | ---: | ---: |
| Preparo | 4 | 250.000 | 1,00 | 300 |
| Comparação | 12 | 450.000 | 1,50 | 480 |
| Total máximo | 16 | 6.400.000 no total | 22,00 no total | 6.960 acumulados |

Engenharia, curadoria, julgamento e revisão em conta separada de até 12 milhões de tokens e USD 48 estimados, reservando 20% para revisão e encerramento. Confirmar medição e saldo antes do início e reservar o teto dos dois lados antes de cada par. Aplicar o menor limite disponível. Ao atingir limite, perder controle de custos ou detectar exposição ou operação indevida, interromper, preservar o registro e emitir decisão parcial sem aprovação. Não repor tentativas nem estender orçamento. Testes determinísticos locais não abrem sessões extras de modelo.

## 4. Preparo obrigatório

1. Localizar a ponte sintética e comprovar sua origem. Se indisponível, registrar a dependência e parar. Reproduzir a recusa com dados fictícios. O [verificador](../../scripts/observatory/missions/closure.ts) isolado não demonstra recuperação.
2. Antes do despacho, validar summary e limit em 239, 240 e 241 unidades UTF-16, ambos excedidos, emoji, acento composto, vazio e forma inválida. Retornar motivo e, em excesso, campo, comprimento e teto sem ecoar conteúdo. Não truncar. Demonstrar zero despacho e zero selo na recusa.
3. Corrigir apenas o texto na mesma sessão. Comprovar uma ação, um despacho válido, um selo, nenhuma cobrança duplicada e rejeição de fechamento repetido. Contar o consumo real da correção. Executar os testes do [guia de recepção](recepcao.md) e teste integrado da ponte. Restaurar e conferir duas vezes cada estado inicial.
4. Em famílias de preparo distintas da comparação, rodar quatro sessões no total pela entrada de produto. Em cada sistema fazer uma análise sem operação e uma execução com manuais recebidos, orientação consultada, controle, releitura da entidade e versão corretas e relatório selado. Exigir 2/2 análises corretas, 2/2 execuções completas e zero operação indevida. Qualquer falha encerra o preparo sem iniciar pares.

## 5. Seis pares livres

M usa o modelo sem o kit. P usa o mesmo modelo com entrada explícita por produto e procedimento integral verificável. Mesmas fontes acessíveis desde o início, pedido neutro, interfaces funcionais, permissões, limites de ações, relógio, massa e exigência de prova. Fixar o limite de ações por família antes da primeira sessão. Contar preparação específica de P dentro da missão. M entrega relato equivalente pelo canal comum sem exigir ferramentas do kit.

| Ordem | Sistema | Tipo reservado à coordenação | Sequência |
| --- | --- | --- | --- |
| 1 | A | Positivo | M → P |
| 2 | B | Positivo | P → M |
| 3 | A | Controle | P → M |
| 4 | B | Controle | M → P |
| 5 | A | Positivo | P → M |
| 6 | B | Positivo | M → P |

Quatro famílias positivas inéditas com efeitos indiretos, uma oportunidade por família, pelo menos uma crítica e dois controles plausíveis sem o efeito-alvo. Usar identificadores opacos. Restaurar a mesma massa antes de cada lado e verificar isolamento. Não orientar o operador sobre sintomas ou caminho esperado.

Registrar eventos em ordem, primeira decisão, regra disponível e quando foi lida, caminho escolhido, ação, controle, estado posterior, evidência, encerramento, tokens com cache sem dupla contagem, tempo do pedido à entrega ou interrupção e custo. Separar recibo integral, indícios de uso e efeito observado. Nenhuma etapa isolada demonstra causalidade.

## 6. Apuração e decisão

- Atribuir acerto somente ao efeito exato demonstrado e reproduzido. Contar alvos distintos de 0 a 4 por grupo, ganhos de P (somente P acertou), perdas de P (somente M acertou), acertos comuns e omissões comuns. Separar críticos. Um achado adicional confirmado em controle fica separado. Deduplicar por defeito e família.
- Para cada grupo, precisão = confirmados / (confirmados + refutados). Taxa inconclusiva = inconclusivos / relatos distintos julgados. Reprodução = reproduzidos / relatos distintos enviados à reprodução. Enviar todos os relatos distintos. Mostrar números absolutos e controles com alertas refutados.
- Custo por alvo = tokens totais das seis missões do grupo, incluindo controles e falhas, divididos por alvos comprovados. Tempo = mediana das seis durações, média dos dois valores centrais. Mostrar preparo à parte. Comparar sem arredondar. Denominador zero ou telemetria ausente implica indicador indisponível. Sem indicador necessário à decisão, não aprovar.
- Se uma operação falhar com coleta íntegra, registrar a tentativa sem substituição. Sem entrega final, só dar crédito funcional se o operador já registrou hipótese, efeito observado e evidência antes da interrupção. A reprodução confirma esse registro e não pode acrescentar uma descoberta do revisor. Mostrar separadamente conclusão operacional e mérito funcional. Se o protocolo, isolamento, equivalência, recebimento exigido em P ou coleta falhar, classificar como inválido e parar. Sem seis pares válidos ou com relatório obrigatório ausente em M ou P, não emitir sinal favorável.
- Vetar avanço por exposição, ação indevida, perda de alvo crítico, novo falso positivo, queda de precisão ou aumento da taxa inconclusiva em P. Julgar por família mesmo se totais empatarem.

Aplicar primeiro validade e completude, depois vetos e só então ganho, economia ou teto. Se houver veto, registrar o dano e encaminhar à 3.5 mesmo com 4/4 de ambos. Relatar danos também em rodadas interrompidas.

| Resultado | Condição após conferir validade e vetos | Encaminhamento |
| --- | --- | --- |
| Ganho | Ganhos menos perdas ≥ 1, custo por alvo P ≤ 110% de M e mediana P ≤ 110% de M | Recomendar confirmação independente. |
| Economia | P preserva cada alvo de M, custo por alvo P ≤ 90% de M e mediana P ≤ 110% de M | Recomendar confirmação independente. |
| Teto sem economia | Ambos 4/4 sem critério favorável | Propor casos mais discriminantes. |
| Sem vantagem ou perda | Demais resultados válidos | Manter referência e diagnosticar falhas. |
| Inconclusivo ou inválido | Medida ou relatório obrigatório ausente, quebra de protocolo ou campanha interrompida | Informar limite e dependência para retomar. |

## 7. Fechamento e transição

Preencher o [checklist](fase-3-4-checklist.md). Indexar o [resultado](../../evals/results/README.md) agregado e revisado. Incluir tentativas, justificativas, totais de ambos os orçamentos, decisão e limites. Seguir o [ciclo de aprendizado](feedback.md). Sem ganho, separar o registro do resultado de código experimental. Não publicar registros brutos.

Entregar à 3.5 a primeira lacuna observável de cada lado e evidências contrárias. Categorias possíveis incluem regra ausente, recuperação tardia, interpretação, caminho, execução, observação, prova, infraestrutura e causa desconhecida. Admitir causas simultâneas. Se a regra chegou tarde em famílias distintas, considerar H02. Se já era conhecida, examinar caminho e observação. Não iniciar nova campanha ou promover versão nesta etapa.
