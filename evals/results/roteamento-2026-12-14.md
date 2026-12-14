# Seleção de skills em 14/12/2026

## Resultado

Um agente Codex com contexto novo escolheu a skill esperada nos 19 pedidos de ativação e nos 19 pedidos de encaminhamento. Uma amostra por categoria e skill serve para verificar o mecanismo de avaliação. Não há base para concluir estabilidade, qualidade da execução, generalização ou ganho em descoberta de defeitos.

## Protocolo

A rodada usou 38 solicitações sintéticas de desenvolvimento em um único lote. O agente recebeu somente os nomes, descrições e pedidos, sem o gabarito. O enunciado solicitou uma escolha por pedido e permitiu responder `none`. O verificador comparou cada escolha com o destino esperado. O encaminhamento é atribuído à skill para a qual aquele pedido é um contraexemplo.

| Campo | Valor |
| --- | --- |
| Modelo | GPT-6 · Codex · esforço não registrado |
| Catálogo | `7fa207cb3d41ecc3` |
| Protocolo | Roteamento v1 · eba29d0bc6521698 |
| Repetições | Uma por pedido |
| Tokens e duração | Sem medição individual |
| Falhas de preparo e respostas omitidas | 0 |

A versão é o resumo SHA-256 das descrições ordenadas, truncado a 16 caracteres. Os identificadores dos pedidos usam o mesmo cálculo sobre o texto de entrada. As respostas abaixo permitem conferir a pontuação sem publicar registros de sessão ou dados de clientes.

## Seleções observadas

| ID do pedido | Skill escolhida |
| --- | --- |
| 067978a0b3958b50 | qa-desenvolver |
| 0f188d742d58ac60 | qa-automatizar |
| 10a94d510c5708ce | qa-automatizar |
| 12490c6bd8ab5453 | qa-revisar |
| 12b59383d1a95564 | qa-automatizar |
| 136578498ddbcfca | qa-investigar |
| 1473e56795560973 | qa-avaliar-skill |
| 1efbfb8a779deba8 | qa-revisar |
| 35ef621499cf3861 | qa-investigar |
| 44dc5704bf167db7 | qa-investigar |
| 457c6e0fb3be5676 | qa-release-notes |
| 45c162966d99af6f | qa-planejar |
| 517e2bd9d07de59a | qa-impacto |
| 5393447c93354ea6 | qa-qualidade |
| 61a5f77a7c6edb59 | qa-inteligencia |
| 65d8eabeb2d7205e | qa-coordenar |
| 67d9afb328faf46b | qa-regressao |
| 8034a20a0512ee42 | qa-reportar |
| 815a776193fb6d4a | qa-comparar |
| 8f734e363cfc1821 | qa-revisar |
| 94f9b38a048d705f | qa-reportar |
| 978ac4620bddcee4 | qa-investigar |
| 9a4e9a6d8d83b4af | qa-evoluir |
| 9c73a15263397e86 | qa-regressao |
| 9cc05112aa8ae43c | qa-impacto |
| a85e18afd0b3271c | qa-arquitetura |
| aa2969a287874d01 | qa-metricas |
| adcfe9026cfda14c | qa-qualidade |
| ade547a065d29488 | qa-impacto |
| c86eef1d7ff7561f | qa-avaliar-skill |
| d7c7134c382a9839 | qa-desenvolver |
| d969cec5f019a7cb | qa-explorar |
| db7639a36abd94e4 | qa-retestar |
| e0f1de6a86df7d86 | qa-release-notes |
| e3109077f8ed4835 | qa-comparar |
| e3392752a726d21f | qa-coordenar |
| ede25b2cd688c634 | qa-retestar |
| eea978a64d09e9ba | qa-automatizar |
