---
name: qa-retestar
description: Retestar um chamado confirmado na versão local corrigida com massa rastreável e comparação contra a falha observada.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

# Reteste

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Identifique a versão que apresentou o defeito, a versão instalada para reteste, a preparação e o estado que distingue a falha. Restaure a massa sintética. Confirme que os passos preparatórios preservam suas pré-condições antes de repetir operações persistentes.

Use `retest F1 reteste.json` com `url`, `version`, `setup` e `prerequisites`, conforme `docs/ciclo.md`. Registre no resumo a asserção comparada, o resultado e a versão. Trate uma falha de infraestrutura, uma mudança de oráculo ou preparação incompleta como inconclusiva. Use `retest F1` para ler o último registro.

No [ciclo assistido](../../docs/ciclo.md#compartilhar-a-decisão-entre-missões), confira a regra vigente na versão de destino quando houver permissão. Compare o registro e as precondições com a falha original. Se a massa mudou de significado, faltou uma preparação ou a regra mudou, trate a decisão como pendente mesmo diante de um resultado positivo. Preserve os identificadores das duas tentativas e seus arquivos.
