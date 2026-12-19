# Rastreabilidade da Fase 2.3

[Decisão anterior](fase-2-2.md) · [Resultados](../../evals/results/confiabilidade-20261219.md) · [ADR 0044](../arquitetura/decisoes/0044-auditoria.md)

As entregas são 01 auditoria, 02 estado da prova, 03 clientes, 04 conferência seletiva, 05 investigação, 06 automação, 07 memória e retomada, 08 observatório e 09 guias e integração. As medições locais não promovem uma estratégia operacional.

| ID | Requisito | Decisão na 2.2 | Entrega | Situação na 2.3 |
| --- | --- | --- | --- | --- |
| R01 | Separar o conteúdo de uso e engenharia na origem | Padrão · 21 operacionais separadas | 05 | Perfis preservados na instalação de teste |
| R02 | Manter uma fonte por skill e perfis distintos | Padrão · 5 de engenharia e 3 restritas fora do uso | 03 | Separação de fontes preservada |
| R03 | Reduzir contexto sem perder instruções | Pendente · nenhum ganho de contexto confirmado | 03 | Sem conclusão econômica de contexto |
| R04 | Carregar somente as referências necessárias | Opcional · referência sob demanda em ponte | 03 | Manual lido no Claude, Codex bloqueado |
| R05 | Instalação local compartilhável com amigos | Opcional · restauração local por manifesto | 03 | Cópias locais descartáveis |
| R06 | Funcionar com Codex e Claude sem chave adicional do núcleo | Pendente · 7/8 caminhos exatos e limitações nativas | 03 | Bloqueado no Codex nativo |
| R07 | Áreas especializadas com fronteiras próprias | Padrão · contratos por módulo | 01 | Extrator externo à operação |
| R08 | Composição dinâmica de especialistas predefinidos | Pendente · perda com especialista | 05 | Sem novo ensaio de especialistas |
| R09 | Permitir que um especialista peça ajuda | Pendente · ajuda guiada, sem autonomia | 05 | Sem delegação automática |
| R10 | Preservar cada objetivo de um pedido natural | Rejeitado · D perdeu um pedido | 04 | Manter rejeição anterior |
| R11 | Acesso a investigação, API, diagnóstico e relatório pelo pedido | Opcional · consultas separadas por fonte | 07 | Pedido composto em ensaio determinístico |
| R12 | Separar análise, autorização e execução | Opcional · autorização explícita em laboratório | 03 | Recomendar repetir não autoriza nova ação |
| R13 | Conferir a trajetória padrão e a opcional | Rejeitado · 33 contra 34 em 36 | 04 | Inconclusivo para conferência seletiva |
| R14 | Adicionar área sem reescrever o núcleo | Opcional · exercício reversível | 09 | Extensão sintética executada |
| R15 | Evitar listas de capacidades divergentes | Padrão · índice derivado, sem nova lista em produção | 08 | Projeção dos registros existentes |
| R16 | Reutilizar ferramentas entre áreas | Opcional · cinco consultas locais | 07 | Contraste local de memória e prova |
| R17 | Conhecimento vivo por produto e entrega | Opcional · memória isolada em ensaio | 07 | Decisão influenciada em massa construída |
| R18 | Atualizar continuamente o conhecimento com fontes externas | Pendente · atualização local, sem sincronização | 07 | Sem sincronização externa |
| R19 | Histórico de falhas, automações, massas e logs úteis | Opcional · histórico limitado à massa | 08 | Tentativas e ações visíveis |
| R20 | Separar hipótese, observação, proposta e regra vigente | Opcional · distinguir vigência de observação | 07 | Só regra vigente confirmada decide |
| R21 | Evitar revalidar regra retirada depois de restaurar cópia | Opcional · retirada prevalece no ensaio | 07 | Retirada e restauração sem reativação |
| R22 | Saber o que consultar e medir se ajudou | Pendente · poucos contrastes por recurso | 07 | Influência por construção, sem ganho causal |
| R23 | Aprender entre produtos sem misturar dados | Pendente · isolamento local sem transferência | 07 | Isolamento sintético, sem transferência |
| R24 | Manter identidade ao renomear e mudar componente | Opcional · identidade em laboratório | 07 | Identidade por organização e produto |
| R25 | Importar chamados do Zoho Sprints | Opcional · exportação sintética local | 07 | Sem nova conexão Sprints |
| R26 | Aproveitar resultados de Cypress e Playwright | Pendente · Playwright real e Cypress sintético | 06 | Cypress e Playwright reais no laboratório |
| R27 | Conectar GitLab, ReportPortal e Confluence | Pendente · conectores futuros | Futuro | Conectores corporativos fora da rodada |
| R28 | Ligar Investigation a Automation e retirar crédito sem prova | Pendente · divergência no cliente após retirada | 02 | Prova retirada sem apagar achado |
| R29 | Recomendar antes de automatizar | Opcional · recomendar sem disparar | 03 | Recomendação de repetição ainda ambígua |
| R30 | Executar automaticamente missões aprovadas | Pendente · execução automática futura | Futuro | Sem execução autônoma |
| R31 | Medir em laboratório e com juiz independente | Pendente · juízes dos abertos, reserva fechada | 01 | Replay e revisão, reserva fechada |
| R32 | Evitar ajuste ao laboratório e generalizar | Pendente · sem generalização | 05 | Sem generalização em famílias inéditas |
| R33 | Medir vantagem operacional sem confundir grupos | Pendente · nenhuma vantagem confirmada | 08 | Custos separados, sem vantagem global |
| R34 | Manter isolamento, revisão, suíte e governança | Padrão · revisão e controles exigidos | 09 | Revisão e controles de integração |
| R35 | Orquestrar Astra, Claude e contingência Sol | Pendente · Claude observado, contingência sem acionamento | 09 | Modelos Claude confirmados, sem troca |
| R36 | Painel vivo e retrospectiva escura com diagramas | Opcional · acompanhamento local | 09 | Painel e retrospectiva local |
| R37 | Matriz durável ligando decisão, entrega e validação | Padrão · este registro por requisito | 09 | Matriz com histórico preservado |
| R38 | Repositório que pode evoluir para plugin ou MCP | Pendente · fronteiras locais, sem plugin | 09 | Avaliador extensível sem plugin |
| R39 | Performance Intelligence e novas técnicas | Pendente · desempenho futuro | Futuro | Área de desempenho adiada |
| R40 | Serviço híbrido e compartilhamento de equipe | Pendente · serviço futuro | Futuro | Serviço híbrido adiado |
