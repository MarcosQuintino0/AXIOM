# Critérios de integração

| Mudança | Evidência antes de integrar |
|---|---|
| Texto isolado | Conferência das instruções e links. O próprio autor pode revisar. |
| Correção | Reprodução anterior, teste direcionado, suíte completa e revisão independente. |
| Skill | Validação do contrato, pedido que deve ativá-la e outro que não deve, simulação funcional e revisão independente. |
| Arquitetura ou processo | Cenário válido e tentativas inválidas, compatibilidade, comparação anterior, suíte completa e revisão independente. |
| Descoberta de defeitos | Acrescente [experimento controlado](experimentos.md) quando o comportamento de descoberta mudar, mesmo em correção. |

Os trabalhos Testes e Windows executam a suíte em Ubuntu e Windows. Os trabalhos Estática Linux e Estática Windows rodam o perfil obrigatório de qualidade em paralelo à suíte em checkouts separados. Cada job usa a mesma revisão do PR. Uma execução ausente, cancelada, duplicada ou com falha bloqueia a integração. O trabalho Skills valida o catálogo e entrega o [observatório](../engenharia/observatorio.md) como artefato. A CI executa `npm run quality`, `npm test`, o exemplo de compatibilidade e `npm run validar:skills` nos PRs para as duas branches. A execução no Linux mede a [cobertura das mudanças](../engenharia/cobertura.md). O comando local `npm run check` reúne os controles estáticos e a suíte. O perfil `npm run gates:release` acrescenta o exemplo. Confira o [relatório de verificações](../engenharia/controles.md). Em texto isolado é dispensável repetir a suíte completa localmente. O validador das skills confere nomes, descrições em uma linha, corpos e links locais das entradas e da governança. O conteúdo funcional precisa ser exercitado.

Revise os [limites de engenharia](../engenharia/qualidade.md) e as responsabilidades de cada arquivo. Confira se a alteração preserva a força dos testes, das validações de entrada e do fluxo de CI. O registro de dívida só pode diminuir após sua adoção.

Outro agente recebe o pedido, o diff e a revisão exata. Deve conferir riscos, limites de autorização, falhas, testes frágeis e documentação. O agente revisor só lê e informa achados com arquivo, impacto e condição de reprodução. Corrija pendências, repita os testes relevantes e peça nova revisão do que mudou. Um agente sem contexto anterior é preferível em comparações cegas.

O responsável registra tentativas vazias e falhas de infraestrutura. Não contabilize como aprovados casos ignorados ou que não foram executados. A aprovação da CI não comprova ganho de qualidade de uma estratégia de investigação.
