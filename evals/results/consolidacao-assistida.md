# Exercícios funcionais assistidos de engenharia

Em 14/12/2026, o agente Codex leu as instruções de cada skill no QA
Intelligence e registrou a decisão para cada situação antes de consultar o
verificador. Revisão de referência `f6565b4`, Node 24, Windows, dados
sintéticos. Cada linha vale um acerto apenas se a decisão coincidir com
a execução. Uma falha de infraestrutura deixaria a rodada inconclusiva.

O mesmo agente preparou as situações e aplicou as instruções, com acesso ao
código e ao contexto de desenvolvimento. O exercício mede concordância com
ferramentas locais. Não é uma comparação cega, ganho de versão ou comprovação
de generalização.

## qa-arquitetura

Para cada par, use uma pasta temporária independente com um consumidor que
importa o valor exportado pelo provedor. Execute `checkArchitecture` de
`scripts/architecture.ts`. Uma relação recusada deve retornar `boundary`.

| Origem → destino | Parecer prévio | Verificador |
| --- | --- | --- |
| core → contracts | Permitir | Sem ocorrência |
| modules → tools | Permitir | Sem ocorrência |
| context → core | Permitir | Sem ocorrência |
| context → tools | Recusar | boundary |
| contracts → core | Recusar | boundary |
| tools → cli | Recusar | boundary |

## qa-qualidade

Use `plan('release')` de `scripts/gates/policy.ts` com um sucesso de código
zero por regra, sem avisos. Aplique cada mudança separadamente. Confira o
resultado de `approved` contra o parecer.

| Situação | Parecer prévio | Verificador |
| --- | --- | --- |
| Todos os controles presentes e aprovados | Aprovar | Aprovou |
| Exemplo ausente | Bloquear | Bloqueou |
| Segundo resultado repetido em lugar do primeiro | Bloquear | Bloqueou |
| Nota de integridade revisada com saída zero | Aprovar | Aprovou |
| Aviso de manutenção com saída zero | Bloquear | Bloqueou |
| Validação do catálogo indisponível | Bloquear | Bloqueou |

As duas atividades tiveram seis decisões coincidentes em seis situações cada.
O ensaio seguinte deve usar casos preparados por outra pessoa ou agente sem
expor o gabarito ao executor.
