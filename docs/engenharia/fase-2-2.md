# Coordenação e prova na Fase 2.2

A [decisão](../arquitetura/decisoes/0043-releitura.md) preserva a entrada instalada. Veja a [comparação por braço](../../evals/results/coordenacao-20261219.md), o [aprendizado](../../evals/aprendizados/APR-0013.md) e a [matriz anterior](fase-2-1.md).

## Entregas

- 01 · Fixar a referência
- 02 · Congelar regras e limites
- 03 · Reproduzir a queda sem novas chamadas
- 04 · Simplificar o coordenador
- 05 · Instalação e contexto
- 06 · Montar a jornada de referência
- 07 · Comparar A, B, C e D nos abertos
- 08 · Ligar memória à decisão
- 09 · Medir o valor de cada recurso
- 10 · Validar a missão completa
- 11 · Validar em famílias novas
- 12 · Decidir por componente
- 13 · Documentar e integrar com reversão
- 14 · Entregar a conclusão

## Como interpretar

01 e 02 fixam a referência e os critérios. Em 03, dos 23 conjuntos iniciais corretos no replay de 36 pedidos antigos, 22 se perderam e um foi recuperado entre os demais. Em 04 e 07 a orientação leve e a releitura foram avaliadas fora do pacote. Em 05 houve sete caminhos exatos em oito tentativas, sem comprovar toda a leitura nativa. Em 06 e 10 a ponte separou consulta, autorização e execução. Em 08 e 09 a memória e os especialistas foram opcionais. Uma perda ao usar especialista exige nova comparação com o mesmo canal de fonte. A regressão bloqueou 11 e determinou a decisão 12.

Para conferir 13, siga o [exercício de extensão](extensao.md) e restaure os [perfis](../perfis.md) por manifesto. Em 14, painel e retrospectiva ficam no laboratório. Opcional inclui demonstrações locais sem distribuição. Pendente não habilita operação.

| ID | Requisito | Fase 2.1 | Entrega | Decisão e alcance |
| --- | --- | --- | --- | --- |
| R01 | Separar o conteúdo de uso e engenharia na origem | Integrado | 05 | Padrão · 21 operacionais separadas |
| R02 | Manter uma fonte por skill e perfis distintos | Integrado | 05 | Padrão · 5 de engenharia e 3 restritas fora do uso |
| R03 | Reduzir contexto sem perder instruções | Pendente | 05/11 | Pendente · nenhum ganho de contexto confirmado |
| R04 | Carregar somente as referências necessárias | Parcial | 05 | Opcional · referência sob demanda em ponte |
| R05 | Instalação local compartilhável com amigos | Local | 05 | Opcional · restauração local por manifesto |
| R06 | Funcionar com Codex e Claude sem chave adicional do núcleo | Local | 05/10 | Pendente · dois clientes por ponte, 7 de 8 caminhos exatos sem confirmação de toda a leitura nativa |
| R07 | Áreas especializadas com fronteiras próprias | Integrado | 04/13 | Padrão · contratos por módulo |
| R08 | Composição dinâmica de especialistas predefinidos | Experimental | 09 | Pendente · perda com especialista |
| R09 | Permitir que um especialista peça ajuda | Experimental | 09 | Pendente · ajuda guiada, sem autonomia |
| R10 | Preservar cada objetivo de um pedido natural | Rejeitado | 03/11 | Rejeitado · D perdeu um pedido |
| R11 | Acesso a investigação, API, diagnóstico e relatório pelo pedido | Parcial | 06/10 | Opcional · consultas separadas por fonte |
| R12 | Separar análise, autorização e execução | Parcial | 04/10 | Opcional · autorização explícita em laboratório |
| R13 | Conferir a trajetória padrão e a opcional | Medido | 07/11 | Rejeitado · 33 contra 34 em 36 |
| R14 | Adicionar área sem reescrever o núcleo | Validado localmente | 13 | Opcional · exercício reversível |
| R15 | Evitar listas de capacidades divergentes | Parcial | 04/13 | Padrão · índice derivado, sem nova lista em produção |
| R16 | Reutilizar ferramentas entre áreas | Opcional | 06 | Opcional · cinco consultas locais |
| R17 | Conhecimento vivo por produto e entrega | Experimental | 08 | Opcional · memória isolada em ensaio |
| R18 | Atualizar continuamente o conhecimento com fontes externas | Parcial | 08 · sincronização futura | Pendente · atualização local, sem sincronização |
| R19 | Histórico de falhas, automações, massas e logs úteis | Parcial | 08/10 | Opcional · histórico limitado à massa |
| R20 | Separar hipótese, observação, proposta e regra vigente | Experimental | 08 | Opcional · distinguir vigência de observação |
| R21 | Evitar revalidar regra retirada depois de restaurar cópia | Experimental | 08 | Opcional · retirada prevalece no ensaio |
| R22 | Saber o que consultar e medir se ajudou | Pendente | 09 | Pendente · poucos contrastes por recurso |
| R23 | Aprender entre produtos sem misturar dados | Parcial | 08 · transferência futura | Pendente · isolamento local sem transferência |
| R24 | Manter identidade ao renomear e mudar componente | Experimental | 08 | Opcional · identidade em laboratório |
| R25 | Importar chamados do Zoho Sprints | Local | 06 · exportação local | Opcional · exportação sintética local |
| R26 | Aproveitar resultados de Cypress e Playwright | Parcial | 10 | Pendente · Playwright real e Cypress sintético |
| R27 | Conectar GitLab, ReportPortal e Confluence | Futuro | futuro | Pendente · conectores futuros |
| R28 | Ligar Investigation a Automation e retirar crédito sem prova | Experimental | 10 | Pendente · divergência no cliente após retirada |
| R29 | Recomendar antes de automatizar | Opcional | 06 | Opcional · recomendar sem disparar |
| R30 | Executar automaticamente missões aprovadas | Futuro | futuro | Pendente · execução automática futura |
| R31 | Medir em laboratório e com juiz independente | Medido | 11 | Pendente · juízes dos abertos, reserva fechada |
| R32 | Evitar ajuste ao laboratório e generalizar | Parcial | 02/11 | Pendente · sem generalização |
| R33 | Medir vantagem operacional sem confundir grupos | Medido | 12 | Pendente · nenhuma vantagem confirmada |
| R34 | Manter isolamento, revisão, suíte e governança | Controlado | 13 | Padrão · revisão e controles exigidos |
| R35 | Orquestrar Astra, Claude e contingência Sol | Controlado | 01/13 | Pendente · Claude observado, contingência sem acionamento |
| R36 | Painel vivo e retrospectiva escura com diagramas | Entregue localmente | 14 | Opcional · acompanhamento local |
| R37 | Matriz durável ligando decisão, entrega e validação | Entregue | 14 | Padrão · este registro por requisito |
| R38 | Repositório que pode evoluir para plugin ou MCP | Parcial | 13 · plugin futuro | Pendente · fronteiras locais, sem plugin |
| R39 | Performance Intelligence e novas técnicas | Futuro | futuro | Pendente · desempenho futuro |
| R40 | Serviço híbrido e compartilhamento de equipe | Futuro | futuro | Pendente · serviço futuro |
