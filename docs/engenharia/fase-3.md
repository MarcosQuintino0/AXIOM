# Fase 3 · Evidência de investigação funcional

Consulte a [referência](../../evals/baselines/investigacao-f3.md), o [protocolo](../../evals/experiments/EXP-0013.md) e os [resultados](../../evals/results/investigacao-f3.md). Esta matriz indica destinos e decisões. Uma linha com destino futuro continua pendente.

## Separação das responsabilidades

O perfil de uso mantém qa-investigar e os comandos de planejamento e execução. O QA autoriza a missão. O operador escolhe. O kit limita ações, identifica a entrega e confirma efeitos. A engenharia verifica a [prontidão](prontidao.md), preserva recibos e concilia [eventos](eventos.md). O avaliador separado confronta a leitura com a regra e revisa o texto. Nunca atribua consumo do turno a cada chamada interna.

O laboratório aberto, as simulações, o controle de fila e a análise por pares ficam fora do pacote de uso. Sem novos serviços ou dependências. Para repetir a conferência do contrato, execute npm ci e node --import tsx --test tests/unit/mission-events.test.ts em uma cópia de engenharia. Para reconstruir um caso sintético, prepare dois pedidos reservados, autorize somente o despacho do primeiro, execute esse despacho e releia ambos no prazo. Só o alvo deve mudar. Repita com o efeito ausente, depois restaure o controle. Compare alertas com o estado lido, sem inferir causa.

## Adoção e reversão

Mantenha o perfil de uso atual. Reconfira o manifesto antes de instalar em cópia separada e restaure a cópia anterior se o conteúdo mudar. Desligue a coleta omitindo o envelope opcional. Preserve o histórico original. As políticas ficaram no laboratório. Não misture produtos, não confirme uma regra a partir da resposta do operador e não consulte memória incompatível com a missão. Uma reserva nova exige autorização, avaliador independente, saldo e finalista. Não ampliar a campanha automaticamente.

| ID | Entrega | Decisão | Validação |
| --- | --- | --- | --- |
| 01 | Congelar a referência B | B mantida | [129 arquivos](../../evals/results/investigacao-f3.md) |
| 02 | Estabilizar o ambiente | B mantida | [Guarda e sonda](../../evals/results/investigacao-f3.md) |
| 03 | Instrumentar a missão | Engenharia integrada | [Testes de eventos](../../evals/results/investigacao-f3.md) |
| 04 | Qualificar o uso nativo | Padrão B | [4 sessões](../../evals/results/investigacao-f3.md) |
| 05 | Laboratório de decisões | Padrão B | [Restauração](../../evals/results/investigacao-f3.md) |
| 06 | Separar escolha e interpretação | Rejeitada para adoção | [48 sessões](../../evals/results/investigacao-f3.md) |
| 07 | Investigação adaptativa | P2 rejeitada para adoção | [Troca de família](../../evals/results/investigacao-f3.md) |
| 08 | Ampliar os caminhos de teste | B mantida | [Reprodução](../../evals/results/investigacao-f3.md) |
| 09 | Comparar B e P em missões completas | P2 rejeitada para adoção | [24 pares](../../evals/results/investigacao-f3.md) |
| 10 | Diagnosticar contexto e chamadas | Padrão B | [16 consultas](../../evals/results/investigacao-f3.md) |
| 11 | Testar resposta incremental | Incremental desligada | [12 pares](../../evals/results/investigacao-f3.md) |
| 12 | Conhecimento vivo | Consulta sob demanda, sem promoção | [36 sessões](../../evals/results/investigacao-f3.md) |
| 13 | Especialistas sob demanda | Especialista desligado | [24 sessões](../../evals/results/investigacao-f3.md) |
| 14 | Fechar a jornada entre áreas | B mantida | [Contraste de asserção](../../evals/results/investigacao-f3.md) |
| 15 | Congelar uma única finalista | B mantida | [Sem elegível](../../evals/results/investigacao-f3.md) |
| 16 | Avaliar transferência | Pendente | [Sem autorização](../../evals/results/investigacao-f3.md) |
| 17 | Documentar, integrar e entregar | Engenharia, versão mantida | [Revisão por PR](../../evals/results/investigacao-f3.md) |

## Rastreabilidade

| ID | Requisito | Destino |
| --- | --- | --- |
| R01 | Separar o conteúdo de uso e engenharia na origem | 03/17 |
| R02 | Manter uma fonte por skill e perfis distintos | 03/17 |
| R03 | Reduzir contexto sem perder instruções | 10/11 |
| R04 | Carregar somente as referências necessárias | 10/11 |
| R05 | Instalação local compartilhável com amigos | 04/17 |
| R06 | Funcionar com Codex e Claude sem chave adicional do núcleo | 02/04 |
| R07 | Áreas especializadas com fronteiras próprias | 07/17 |
| R08 | Composição dinâmica de especialistas predefinidos | 13 |
| R09 | Permitir que um especialista peça ajuda | 13 |
| R10 | Preservar cada objetivo de um pedido natural | 04/09 |
| R11 | Acesso a investigação, API, diagnóstico e relatório pelo pedido | 14 |
| R12 | Separar análise, autorização e execução | 02/04 |
| R13 | Conferir a trajetória padrão e a opcional | 09/16 |
| R14 | Adicionar área sem reescrever o núcleo | 08/17 |
| R15 | Evitar listas de capacidades divergentes | 07/17 |
| R16 | Reutilizar ferramentas entre áreas | 14 |
| R17 | Conhecimento vivo por produto e entrega | 12 |
| R18 | Atualizar continuamente o conhecimento com fontes externas | 12 local · sincronização futura |
| R19 | Histórico de falhas, automações, massas e logs úteis | 12/14 |
| R20 | Separar hipótese, observação, proposta e regra vigente | 12 |
| R21 | Evitar revalidar regra retirada depois de restaurar cópia | 12 |
| R22 | Saber o que consultar e medir se ajudou | 12 |
| R23 | Aprender entre produtos sem misturar dados | 12 isolamento · transferência futura |
| R24 | Manter identidade ao renomear e mudar componente | 12 |
| R25 | Importar chamados do Zoho Sprints | 14 local |
| R26 | Aproveitar resultados de Cypress e Playwright | 14 |
| R27 | Conectar GitLab, ReportPortal e Confluence | futuro |
| R28 | Ligar Investigation a Automation e retirar crédito sem prova | 14 |
| R29 | Recomendar antes de automatizar | 14 |
| R30 | Executar automaticamente missões aprovadas | futuro |
| R31 | Medir em laboratório e com juiz independente | 15/16 |
| R32 | Evitar ajuste ao laboratório e generalizar | 15/16 |
| R33 | Medir vantagem operacional sem confundir grupos | 09/16 |
| R34 | Manter isolamento, revisão, suíte e governança | 17 |
| R35 | Orquestrar Astra, Claude e contingência Sol | 01/17 |
| R36 | Painel vivo e retrospectiva escura com diagramas | 03/17 |
| R37 | Matriz durável ligando decisão, entrega e validação | 17 |
| R38 | Repositório que pode evoluir para plugin ou MCP | 17 contratos · plugin futuro |
| R39 | Performance Intelligence e novas técnicas | futuro |
| R40 | Serviço híbrido e compartilhamento de equipe | futuro |
