# Skills e responsabilidades

[Voltar ao índice](README.md) · [Ferramentas compartilhadas](ferramentas-compartilhadas.md)

O agente escolhe uma estratégia. A skill oferece um método. As ferramentas dão meios para executar tarefas específicas. Uma capacidade nova pode caber em uma skill existente ou ser compartilhada sem precisar de uma nova skill.

## As 16 skills da referência original

O [observatório](../engenharia/observatorio.md) acompanha o catálogo atual, incluindo as três skills de manutenção entregues pelo [programa de excelência](excelencia.md).

A coluna da direita registra como cada uma poderia aproveitar a memória ou ferramentas adicionais. São possibilidades de evolução.

| Skill existente | Uso imaginado |
|---|---|
| [qa-inteligencia](../../skills/qa-inteligencia/SKILL.md) | Explicar o produto com regras, versões, origem e conflitos |
| [qa-impacto](../../skills/qa-impacto/SKILL.md) | Relacionar uma mudança às jornadas afetadas pelo grafo persistente |
| [qa-planejar](../../skills/qa-planejar/SKILL.md) | Sugerir controles baseados em exceções e lacunas conhecidas |
| [qa-coordenar](../../skills/qa-coordenar/SKILL.md) | Compartilhar a mesma revisão de produto com os especialistas e distribuir contexto relevante |
| [qa-investigar](../../skills/qa-investigar/SKILL.md) | Formular hipóteses com referências e registrar observações para revisão |
| [qa-explorar](../../skills/qa-explorar/SKILL.md) | Escolher combinações e percursos permitidos pelo modelo de estados |
| [qa-comparar](../../skills/qa-comparar/SKILL.md) | Distinguir regressão de mudança intencional de regra entre versões |
| [qa-revisar](../../skills/qa-revisar/SKILL.md) | Conferir a evidência e separar a descoberta de uma interpretação ainda incerta |
| [qa-reportar](../../skills/qa-reportar/SKILL.md) | Relacionar o chamado a regras e ocorrências anteriores |
| [qa-retestar](../../skills/qa-retestar/SKILL.md) | Repetir a falha original considerando a vigência da regra |
| [qa-automatizar](../../skills/qa-automatizar/SKILL.md) | Vincular uma regressão à regra confirmada que ela protege |
| [qa-regressao](../../skills/qa-regressao/SKILL.md) | Selecionar testes por efeitos indiretos conhecidos |
| [qa-release-notes](../../skills/qa-release-notes/SKILL.md) | Distinguir o rascunho da publicação que pode alimentar o histórico |
| [qa-metricas](../../skills/qa-metricas/SKILL.md) | Medir o custo da consulta e a contribuição de cada ferramenta |
| [qa-evoluir](../../engineering-skills/qa-evoluir/SKILL.md) | Analisar perdas e levantar propostas de instrumentos de QA |
| [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md) | Cuidar da evolução da plataforma dentro da governança autorizada |

## Responsabilidades candidatas

Os nomes abaixo são referências para retomar a ideia. O agrupamento em skills ou ferramentas continua em discussão.

| Ideia | Pergunta ou entrega que motivou a proposta |
|---|---|
| `qa-onboarding` | O que conseguimos aprender com as fontes autorizadas deste produto e o que permanece desconhecido? |
| `qa-requisitos` | Que regras, exceções, fronteiras e decisões faltam antes de desenvolver? |
| `qa-aceite` | Qual observação comprova cada critério e quais critérios continuam sem evidência? |
| `qa-cobertura` | Que comportamento incorreto ainda passaria pelos testes atuais? |
| `qa-auditar` | Qual é a [recomendação consolidada para a tarefa](auditoria.md)? |
| `qa-dados` | Pedido, estoque, financeiro, comissão e relatório concordam sobre a mesma operação? |
| `qa-jornada` | O usuário consegue concluir a tarefa atravessando diferentes módulos? |
| `qa-massa` | Há registros sintéticos elegíveis ou falta preparação? |
| `qa-migracao` | O que mudou nos dados e regras após a migração? |
| `qa-contratos` | Tela, API, aplicativo e relatórios continuam entendendo os mesmos estados, tipos e formatos? |
| `qa-performance` | O tempo ou consumo mudou com a mesma carga, dados e condições? |
| `qa-usabilidade` | Onde o usuário encontra atrito, dificuldade de recuperação ou barreira de acessibilidade? |
| `qa-compatibilidade` | O fluxo continua utilizável em navegadores, tamanhos de tela e dispositivos diferentes? |
| `qa-documentar` | Gerar explicações funcionais, diagramas e manuais com fontes e versões |
| `qa-relatorio` | Reunir evidências de diferentes avaliações em uma leitura única |
| `qa-estimativa` | Quais riscos, dependências e dados influenciam o esforço de QA? |
| `qa-manutencao` | Quais testes parecem obsoletos, redundantes ou instáveis? |
| `qa-observabilidade` e `qa-incidentes` | Organizar registros permitidos, efeitos, recorrência e causas já documentadas |
| `qa-privacidade` e `qa-conformidade` | Conferir requisitos documentados e indicar evidências ausentes |
| `qa-seguranca` e `qa-remediacao` | Consolidar pareceres defensivos já existentes e acompanhar correções registradas, dentro dos [limites de QA](../../AGENTS.md) |

## Decisão de escopo preservada

**Descartada a proposta de `qa-code-review`.** A revisão da implementação dos desenvolvedores é responsabilidade do desenvolvimento. O QA pode consultar fontes permitidas em somente leitura para entender as regras, rastrear impactos e selecionar verificações funcionais. A revisão independente de um achado de QA e a revisão de mudanças no próprio QA Intelligence continuam com seus papéis atuais.
